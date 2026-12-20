import { CreateDeviceSessionDto, GetDeviceSessionDto } from '../types';

interface NavigatorUADataBrand {
  brand: string;
  version: string;
}

interface NavigatorUAData {
  brands?: NavigatorUADataBrand[];
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    architecture?: string;
    bitness?: string;
    brands?: NavigatorUADataBrand[];
    fullVersionList?: NavigatorUADataBrand[];
    mobile?: boolean;
    model?: string;
    platform?: string;
    platformVersion?: string;
  }>;
}

let cachedHighEntropyInfo: Partial<CreateDeviceSessionDto> | null = null;

function detectBrowserFromUA(ua: string, uaData?: NavigatorUAData): { browserName: string; browserVersion: string } {
  const brandList = uaData?.brands || [];
  const preferredBrand = brandList.find(
    (b) =>
      b.brand &&
      !/not.?a.?brand/i.test(b.brand) &&
      !/chromium/i.test(b.brand)
  ) || brandList.find((b) => b.brand && !/not.?a.?brand/i.test(b.brand));

  const patterns: Array<{ name: string; regex: RegExp }> = [
    { name: 'Edge', regex: /(?:Edg|EdgA|EdgiOS)\/([\d.]+)/i },
    { name: 'Opera', regex: /(?:OPR|Opera)\/([\d.]+)/i },
    { name: 'Samsung Internet', regex: /SamsungBrowser\/([\d.]+)/i },
    { name: 'Firefox', regex: /(?:Firefox|FxiOS)\/([\d.]+)/i },
    { name: 'Chrome', regex: /(?:Chrome|CriOS)\/([\d.]+)/i },
    { name: 'Safari', regex: /Version\/([\d.]+).*Safari/i },
  ];

  for (const p of patterns) {
    const match = ua.match(p.regex);
    if (match) {
      return {
        browserName: p.name,
        browserVersion: match[1] || preferredBrand?.version || 'Unknown',
      };
    }
  }

  if (preferredBrand) {
    let cleanBrand = preferredBrand.brand;
    if (/google chrome/i.test(cleanBrand)) cleanBrand = 'Chrome';
    else if (/microsoft edge/i.test(cleanBrand)) cleanBrand = 'Edge';
    return {
      browserName: cleanBrand,
      browserVersion: preferredBrand.version || 'Unknown',
    };
  }

  if (/Safari/i.test(ua)) {
    return { browserName: 'Safari', browserVersion: 'Unknown' };
  }

  return { browserName: 'Unknown Browser', browserVersion: 'Unknown' };
}

function detectOSFromUA(ua: string, platformStr: string, uaData?: NavigatorUAData): string {
  const uadPlatform = uaData?.platform || '';
  if (/Windows NT 10\.0/i.test(ua)) return 'Windows 10/11';
  if (/Windows NT 6\.3/i.test(ua)) return 'Windows 8.1';
  if (/Windows NT 6\.2/i.test(ua)) return 'Windows 8';
  if (/Windows NT 6\.1/i.test(ua)) return 'Windows 7';
  if (/Windows/i.test(ua) || /Win/i.test(uadPlatform) || /Win/i.test(platformStr)) return 'Windows';

  const androidMatch = ua.match(/Android\s+([\d.]+)/i);
  if (androidMatch) return `Android ${androidMatch[1]}`;
  if (/Android/i.test(ua) || /Android/i.test(uadPlatform)) return 'Android';

  const iosMatch = ua.match(/(?:iPhone OS|CPU OS|CPU iPhone OS)\s+([\d_]+)/i);
  if (iosMatch) return `iOS ${iosMatch[1].replace(/_/g, '.')}`;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';

  const macMatch = ua.match(/Mac OS X\s+([\d_]+)/i);
  if (macMatch) return `macOS ${macMatch[1].replace(/_/g, '.')}`;
  if (/Mac/i.test(ua) || /macOS/i.test(uadPlatform) || /Mac/i.test(platformStr)) return 'macOS';

  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux/i.test(ua) || /Linux/i.test(uadPlatform) || /Linux/i.test(platformStr)) return 'Linux';

  return uadPlatform || platformStr || 'Unknown OS';
}

function detectDeviceTypeAndModel(
  ua: string,
  platformStr: string,
  operatingSystem: string,
  uaData?: NavigatorUAData
): { deviceType: string; deviceModel: string } {
  const isIPad =
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 1);
  const isTabletUA =
    isIPad ||
    /Tablet|PlayBook|Silk|Kindle/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobileUA =
    !isTabletUA &&
    (Boolean(uaData?.mobile) || /Mobi|iPhone|iPod|Android.*Mobile|Windows Phone|BlackBerry/i.test(ua));

  const deviceType = isTabletUA ? 'Tablet' : isMobileUA ? 'Mobile' : 'Desktop';

  let deviceModel = '';
  if (/iPhone/i.test(ua)) deviceModel = 'iPhone';
  else if (isIPad) deviceModel = 'iPad';
  else if (/iPod/i.test(ua)) deviceModel = 'iPod Touch';
  else if (/Android/i.test(ua)) {
    const androidModelMatch = ua.match(/Android[^;]*;\s*([^)]+)\)/i);
    if (androidModelMatch?.[1]) {
      deviceModel = androidModelMatch[1].replace(/\s+Build\/.*/i, '').trim();
    } else {
      deviceModel = 'Android Device';
    }
  } else if (/Macintosh|Mac OS/i.test(ua) || /macOS/i.test(operatingSystem)) {
    deviceModel = 'Mac';
  } else if (/Windows/i.test(ua) || /Windows/i.test(operatingSystem)) {
    deviceModel = 'Windows PC';
  } else if (/CrOS/i.test(ua)) {
    deviceModel = 'Chromebook';
  } else if (/Linux/i.test(ua) || /Linux/i.test(operatingSystem)) {
    deviceModel = 'Linux PC';
  } else {
    deviceModel = platformStr || 'Workstation';
  }

  return { deviceType, deviceModel };
}

function sanitizeHeaderValue(value: string | null | undefined): string {
  if (!value) return '';
  return String(value)
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

export async function refreshDeviceSessionHighEntropyInfo(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const uaData = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;
  if (!uaData?.getHighEntropyValues) return;

  try {
    const hints = await uaData.getHighEntropyValues([
      'platform',
      'platformVersion',
      'model',
      'mobile',
      'fullVersionList',
    ]);

    const updates: Partial<CreateDeviceSessionDto> = {};

    if (hints.platform) {
      const majorVer = hints.platformVersion ? parseInt(hints.platformVersion.split('.')[0], 10) : NaN;
      if (/Windows/i.test(hints.platform) && !Number.isNaN(majorVer)) {
        updates.operatingSystem = majorVer >= 13 ? 'Windows 11' : majorVer >= 1 ? 'Windows 10' : 'Windows';
      } else if (hints.platformVersion) {
        updates.operatingSystem = `${hints.platform} ${hints.platformVersion}`.trim();
      } else {
        updates.operatingSystem = hints.platform;
      }
    }

    if (hints.model && hints.model.trim()) {
      updates.deviceModel = hints.model.trim();
    }

    const fullBrand = (hints.fullVersionList || []).find(
      (b) => b.brand && !/not.?a.?brand/i.test(b.brand) && !/chromium/i.test(b.brand)
    );
    if (fullBrand) {
      let name = fullBrand.brand;
      if (/google chrome/i.test(name)) name = 'Chrome';
      else if (/microsoft edge/i.test(name)) name = 'Edge';
      updates.browserName = name;
      if (fullBrand.version) {
        updates.browserVersion = fullBrand.version;
      }
    }

    cachedHighEntropyInfo = {
      ...(cachedHighEntropyInfo || {}),
      ...updates,
    };
  } catch {
    // High entropy hints may be blocked by permissions policy; fallback UA detection remains active
  }
}

export function getDeviceSessionInfo(): CreateDeviceSessionDto {
  if (typeof navigator === 'undefined') {
    return {
      deviceName: 'Web Browser',
      browserName: 'Unknown',
      browserVersion: 'Unknown',
      operatingSystem: 'Unknown',
      deviceType: 'Desktop',
      deviceModel: 'Unknown',
      ipAddress: null,
      countryCode: null,
    };
  }

  const ua = navigator.userAgent || '';
  const platformStr = navigator.platform || '';
  const uaData = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;

  const detectedBrowser = detectBrowserFromUA(ua, uaData);
  const detectedOS = cachedHighEntropyInfo?.operatingSystem || detectOSFromUA(ua, platformStr, uaData);
  const { deviceType, deviceModel: fallbackModel } = detectDeviceTypeAndModel(ua, platformStr, detectedOS, uaData);

  const browserName = cachedHighEntropyInfo?.browserName || detectedBrowser.browserName;
  const browserVersion = cachedHighEntropyInfo?.browserVersion || detectedBrowser.browserVersion;
  const deviceModel = cachedHighEntropyInfo?.deviceModel || fallbackModel;
  const deviceName =
    deviceModel && browserName
      ? `${browserName} on ${deviceModel}`
      : `${browserName} (${detectedOS})`;

  return {
    deviceName: sanitizeHeaderValue(deviceName) || 'Web Client',
    browserName: sanitizeHeaderValue(browserName) || 'Unknown',
    browserVersion: sanitizeHeaderValue(browserVersion) || 'Unknown',
    operatingSystem: sanitizeHeaderValue(detectedOS) || 'Unknown',
    deviceType: sanitizeHeaderValue(deviceType) || 'Desktop',
    deviceModel: sanitizeHeaderValue(deviceModel) || 'Unknown',
    ipAddress: null,
    countryCode: null,
  };
}

export function getDeviceSessionHeaders(): Record<string, string> {
  const info = getDeviceSessionInfo();
  const headers: Record<string, string> = {};

  if (info.deviceName) {
    headers['DeviceName'] = info.deviceName;
    headers['X-Device-Name'] = info.deviceName;
  }
  if (info.browserName) {
    headers['BrowserName'] = info.browserName;
    headers['X-Browser-Name'] = info.browserName;
  }
  if (info.browserVersion) {
    headers['BrowserVersion'] = info.browserVersion;
    headers['X-Browser-Version'] = info.browserVersion;
  }
  if (info.operatingSystem) {
    headers['OperatingSystem'] = info.operatingSystem;
    headers['X-Operating-System'] = info.operatingSystem;
  }
  if (info.deviceType) {
    headers['DeviceType'] = info.deviceType;
    headers['X-Device-Type'] = info.deviceType;
  }
  if (info.deviceModel) {
    headers['DeviceModel'] = info.deviceModel;
    headers['X-Device-Model'] = info.deviceModel;
  }

  return headers;
}

export function parseJwtClaims(token?: string | null): Record<string, any> | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function getCurrentJwtSessionIdentifiers(): {
  sessionId: string | null;
  browserId: string | null;
  personId: string | null;
} {
  if (typeof localStorage === 'undefined') {
    return { sessionId: null, browserId: null, personId: null };
  }
  const token = localStorage.getItem('token');
  const claims = parseJwtClaims(token);
  if (!claims) {
    return {
      sessionId: null,
      browserId: null,
      personId: localStorage.getItem('personId'),
    };
  }

  const sessionId =
    claims.sessionId ??
    claims.SessionId ??
    claims.session_id ??
    claims.sid ??
    null;
  const browserId =
    claims.browserId ??
    claims.BrowserId ??
    claims.browser_id ??
    null;
  const personId =
    claims.personId ??
    claims.PersonId ??
    localStorage.getItem('personId') ??
    null;

  return {
    sessionId: sessionId !== null && sessionId !== undefined ? String(sessionId) : null,
    browserId: browserId !== null && browserId !== undefined ? String(browserId) : null,
    personId: personId !== null && personId !== undefined ? String(personId) : null,
  };
}

export function normalizeDeviceSessionDto(raw: any): GetDeviceSessionDto {
  return {
    id: Number(raw?.id ?? raw?.Id ?? 0),
    sessionId: String(raw?.sessionId ?? raw?.SessionId ?? ''),
    browserId: String(raw?.browserId ?? raw?.BrowserId ?? ''),
    personId: Number(raw?.personId ?? raw?.PersonId ?? 0),
    deviceName: raw?.deviceName ?? raw?.DeviceName ?? null,
    browserName: raw?.browserName ?? raw?.BrowserName ?? null,
    browserVersion: raw?.browserVersion ?? raw?.BrowserVersion ?? null,
    operatingSystem: raw?.operatingSystem ?? raw?.OperatingSystem ?? null,
    deviceType: raw?.deviceType ?? raw?.DeviceType ?? null,
    deviceModel: raw?.deviceModel ?? raw?.DeviceModel ?? null,
    ipAddress: raw?.ipAddress ?? raw?.iPAddress ?? raw?.IPAddress ?? null,
    countryCode: raw?.countryCode ?? raw?.CountryCode ?? null,
    createdAt: String(raw?.createdAt ?? raw?.CreatedAt ?? ''),
    lastSeen: String(raw?.lastSeen ?? raw?.LastSeen ?? ''),
    revokedAt: raw?.revokedAt ?? raw?.RevokedAt ?? null,
    isRevoked: Boolean(raw?.isRevoked ?? raw?.IsRevoked ?? false),
    isTrusted: Boolean(raw?.isTrusted ?? raw?.IsTrusted ?? false),
  };
}
