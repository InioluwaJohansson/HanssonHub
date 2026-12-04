import * as React from 'react';
import { 
  LayoutDashboard, 
  Sofa, 
  Utensils, 
  Bed, 
  Bath, 
  Car, 
  Trees, 
  Shield,
  Settings,
  Bell,
  User,
  Building2,
  Lightbulb,
  Lock,
  Power,
  Camera,
  Layers,
  LayoutGrid,
  ClipboardList,
  Contact,
  UserCircle,
  Layout as WindowIcon,
  Home as HomeIcon,
  Film,
  ChevronRight,
  Settings2,
  Cpu,
  Radio,
  Video,
  Play,
  Zap
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ROOMS, SECTIONS } from '../constants';
import { ScrollArea } from './ui/scroll-area';
import { Separator } from './ui/separator';
import { motion, AnimatePresence } from 'motion/react';
import { UserProfile, Room, Section } from '../types';
import { API_BASE_URL } from '../config';

const getFullImageUrl = (url: string | null | undefined): string | undefined => {
  if (!url) return undefined;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const cleanUrl = url.startsWith('/') ? url.slice(1) : url;
  const baseDomain = API_BASE_URL.replace(/\/Home_Security$/, '').replace(/\/$/, '');
  
  if (cleanUrl.startsWith('storage/')) {
    return `${baseDomain}/${cleanUrl}`;
  }
  return `${baseDomain}/storage/${cleanUrl}`;
};

export type NavView = 
  | 'dashboard' 
  | 'user-room'
  | 'facility-overview'
  | 'facility-rooms'
  | 'facility-actions'
  | 'facility-hardware'
  | 'facility-externals'
  | 'facility-doors' 
  | 'facility-lights' 
  | 'facility-appliances' 
  | 'facility-utilities'
  | 'facility-cameras' 
  | 'facility-windows'
  | 'contacts' 
  | 'all-users'
  | 'logs' 
  | 'profile'
  | string;

interface SidebarProps {
  activeView: NavView;
  onViewChange: (view: NavView) => void;
  rooms: Room[];
  sections: Section[];
  userProfile: UserProfile;
  isCollapsed: boolean;
}

const iconMap: Record<string, any> = {
  Sofa,
  Utensils,
  Bed,
  Bath,
  Car,
  Trees,
  Shield
};

export function Sidebar({ activeView, onViewChange, rooms, sections, userProfile, isCollapsed }: SidebarProps) {
  const [isFacilitiesOpen, setIsFacilitiesOpen] = React.useState(false);

  const firstName = userProfile?.getPersonDetailsDto?.firstName || '';
  const lastName = userProfile?.getPersonDetailsDto?.lastName || '';
  const userName = userProfile?.getUserDto?.userName || '';
  
  const userInitials = React.useMemo(() => {
    if (firstName && lastName) {
      return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
    }
    if (firstName) {
      return firstName.charAt(0).toUpperCase();
    }
    if (userName) {
      return userName.slice(0, 2).toUpperCase();
    }
    return 'U';
  }, [firstName, lastName, userName]);

  const roleName = userProfile?.getUserDto?.roleName || '';

  const hasMultipleRooms = rooms.length > 1;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'user-room', label: `${firstName}'s Room(s)`, icon: HomeIcon },
  ];

  const userRoleNum = userProfile?.getUserDto?.role;
  const userRoleNameLower = roleName.toLowerCase();
  const isOwner = userRoleNum === 1 || userRoleNameLower === 'owner';
  const isRelativeOrVisitor = ['relative', 'visitor'].includes(userRoleNameLower);
  const canSeeActions = userRoleNum === 1 || userRoleNum === 2 || userRoleNum === 3 || 
                        ['owner', 'wife', 'child'].includes(userRoleNameLower);
  const canSeeUtilities = canSeeActions;

  const facilityItems = [
    { id: 'facilities', label: 'Overview', icon: Layers },
    ...(canSeeActions ? [{ id: 'facility-actions', label: 'Actions', icon: Play }] : []),
    { id: 'facility-appliances', label: 'Appliances', icon: Power },
    { id: 'facility-cameras', label: 'Cameras', icon: Camera },
    { id: 'facility-doors', label: 'Doors', icon: Lock },
    { id: 'facility-externals', label: 'Externals', icon: Radio },
    ...(isOwner ? [{ id: 'facility-hardware', label: 'Hardware', icon: Cpu }] : []),
    { id: 'facility-lights', label: 'Lights', icon: Lightbulb },
    { id: 'facility-windows', label: 'Windows', icon: WindowIcon },
    { id: 'facility-rooms', label: 'Rooms', icon: Sofa },
    { id: 'facility-sections', label: 'Sections', icon: LayoutGrid },
    ...(canSeeUtilities ? [{ id: 'facility-utilities', label: 'Utilities', icon: Zap }] : []),
  ];

  return (
    <motion.div 
      initial={false}
      animate={{ width: isCollapsed ? 80 : 256 }}
      transition={{ duration: 0.4, ease: "easeInOut" }}
      className={cn(
        "flex h-full flex-col border-r bg-card/80 backdrop-blur-xl transition-colors duration-300 overflow-hidden z-40 shrink-0",
        // On screens under 1024px (tablets, foldables unfolded, cover screen), slide over when expanded
        !isCollapsed && "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:shadow-2xl max-lg:z-50 max-lg:w-64"
      )}
    >
      <ScrollArea className="flex-1 px-3 min-h-0">
        <div className={cn(
          "space-y-4 py-4 min-h-full flex flex-col transition-all duration-500",
          !isFacilitiesOpen && "justify-center"
        )}>
          <div className="px-3 py-2 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => onViewChange(item.id)}
                className={cn(
                  "group flex w-full items-center rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
                  activeView === item.id ? "bg-accent text-accent-foreground" : "text-muted-foreground",
                  isCollapsed && "justify-center px-0"
                )}
                title={isCollapsed ? item.label : undefined}
              >
                <item.icon className={cn("h-4 w-4", !isCollapsed && "mr-2")} />
                {!isCollapsed && <span>{item.label}</span>}
              </button>
            ))}

            {/* Facilities Collapsible */}
            {!isRelativeOrVisitor && (
              <div className="space-y-1">
                <button
                  onClick={() => setIsFacilitiesOpen(!isFacilitiesOpen)}
                  className={cn(
                    "group flex w-full items-center rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                    isCollapsed && "justify-center px-0"
                  )}
                  title={isCollapsed ? "Facilities" : undefined}
                >
                  <Settings2 className={cn("h-4 w-4", !isCollapsed && "mr-2")} />
                  {!isCollapsed && <span className="flex-1 text-left">Facilities</span>}
                  {!isCollapsed && <ChevronRight className={cn("h-4 w-4 transition-transform", isFacilitiesOpen && "rotate-90")} />}
                </button>
                
                <AnimatePresence initial={false}>
                  {isFacilitiesOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: "easeInOut" }}
                      className={cn("overflow-hidden space-y-1", !isCollapsed ? "pl-4" : "flex flex-col items-center py-2")}
                    >
                      {facilityItems.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => onViewChange(item.id)}
                          className={cn(
                            "group flex w-full items-center rounded-md transition-colors hover:bg-accent hover:text-accent-foreground",
                            activeView === item.id ? "bg-accent text-accent-foreground" : "text-muted-foreground",
                            !isCollapsed ? "px-3 py-1.5 text-xs font-medium" : "justify-center p-2"
                          )}
                          title={isCollapsed ? item.label : undefined}
                        >
                          <item.icon className={cn(!isCollapsed ? "mr-2 h-3.5 w-3.5" : "h-4 w-4")} />
                          {!isCollapsed && item.label}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {[
              { id: 'contacts', label: 'Contacts', icon: Contact },
              { id: 'all-users', label: 'Users', icon: UserCircle },
              { id: 'logs', label: 'Logs', icon: ClipboardList },
            ].filter((item) => {
              if (isRelativeOrVisitor) {
                return false;
              }
              if (item.id === 'all-users' || item.id === 'logs') {
                const role = userProfile?.getUserDto?.roleName;
                return role === 'Owner' || role === 'Wife';
              }
              return true;
            }).map((item) => (
              <button
                key={item.id}
                onClick={() => onViewChange(item.id)}
                className={cn(
                  "group flex w-full items-center rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
                  activeView === item.id ? "bg-accent text-accent-foreground" : "text-muted-foreground",
                  isCollapsed && "justify-center px-0"
                )}
                title={isCollapsed ? item.label : undefined}
              >
                <item.icon className={cn("h-4 w-4", !isCollapsed && "mr-2")} />
                {!isCollapsed && <span>{item.label}</span>}
              </button>
            ))}
          </div>
        </div>
      </ScrollArea>

      <div className="mt-auto border-t p-4">
        <button 
          onClick={() => onViewChange('profile')}
          className={cn(
            "flex w-full items-center gap-3 px-2 py-2 rounded-md transition-colors hover:bg-accent",
            activeView === 'profile' ? "bg-accent" : "",
            isCollapsed && "justify-center px-0"
          )}
          title={isCollapsed ? "Profile" : undefined}
        >
          <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200/80 flex items-center justify-center overflow-hidden shrink-0 font-bold text-xs tracking-wider uppercase shadow-2xs">
            {userProfile?.getPersonDetailsDto?.imageUrl?.trim() ? (
              <img src={getFullImageUrl(userProfile?.getPersonDetailsDto?.imageUrl) || undefined} alt="Profile" className="h-full w-full object-cover" />
            ) : (
              userInitials
            )}
          </div>
          {!isCollapsed && (
            <div className="flex flex-col text-left">
              <span className="text-xs font-medium">{firstName || 'User'} {lastName?.[0] ? `${lastName[0]}.` : ''}</span>
              <span className="text-[10px] text-muted-foreground">{roleName}</span>
            </div>
          )}
        </button>
      </div>
    </motion.div>
  );
}
