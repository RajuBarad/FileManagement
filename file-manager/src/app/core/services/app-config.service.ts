import { Injectable, computed, signal } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface MenuConfigEntry {
  enabled: boolean;
  label: string;
}

export type RawMenuConfigEntry = boolean | { enabled?: boolean; label?: string };

export interface NotificationConfig {
  enableWebPush: boolean;
  showOptInPrompt: boolean;
  soundEnabled: boolean;
  pollIntervalMs: number;
}

export interface AppRuntimeConfig {
  appName: string;
  companyName: string;
  loginSubtitle: string;
  logoUrl: string;
  showLogoInSidebar: boolean;
  showLogoInLogin: boolean;
  faviconUrl: string;
  apiUrl: string;
  webUrl: string;
  onlyOfficeApiUrl: string;
  offiDocsUrl: string;
  notifications: NotificationConfig;
  menus: Record<string, MenuConfigEntry>;
}

export const DEFAULT_MENU_CONFIG: Record<string, MenuConfigEntry> = {
  files: { enabled: true, label: 'My Drive' },
  shared: { enabled: true, label: 'Shared with me' },
  recent: { enabled: true, label: 'Recent' },
  starred: { enabled: true, label: 'Starred' },
  trash: { enabled: true, label: 'Trash' },
  tasks: { enabled: true, label: 'Tasks' },
  followups: { enabled: true, label: 'Followups' },
  library: { enabled: true, label: 'Library' },
  masters: { enabled: false, label: 'Masters' },
  master_country: { enabled: true, label: 'Country Master' },
  master_state: { enabled: true, label: 'State Master' },
  master_district: { enabled: true, label: 'District Master' },
  master_taluka: { enabled: true, label: 'Taluka Master' },
  master_village: { enabled: true, label: 'Village Master' },
  master_channel: { enabled: true, label: 'Channel Master' },
  master_followup: { enabled: true, label: 'Followup Master' },
  master_scope_of_work: { enabled: true, label: 'Scope of Work Master' },
  master_client: { enabled: true, label: 'Client Master' },
  master_application: { enabled: true, label: 'Task Master' },
  master_invoice: { enabled: true, label: 'Invoice / Bill Master' },
  history: { enabled: true, label: 'User History' },
  admin: { enabled: true, label: 'Admin Dashboard' },
};

const DRIVE_MENU_KEYS = ['files', 'shared', 'recent', 'starred', 'trash'];

const MASTER_MENU_KEYS = [
  'master_country',
  'master_state',
  'master_district',
  'master_taluka',
  'master_village',
  'master_channel',
  'master_followup',
  'master_scope_of_work',
  'master_client',
  'master_application',
  'master_invoice',
];

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function mergeRuntimeAppConfig(raw: any): AppRuntimeConfig {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rawMenus: Record<string, RawMenuConfigEntry> =
    input.menus && typeof input.menus === 'object' ? input.menus : {};

  const mergedMenus: Record<string, MenuConfigEntry> = {};
  const allKeys = new Set([...Object.keys(DEFAULT_MENU_CONFIG), ...Object.keys(rawMenus)]);

  for (const key of allKeys) {
    const def = DEFAULT_MENU_CONFIG[key] || { enabled: true, label: key };
    const entry = rawMenus[key];
    if (typeof entry === 'boolean') {
      mergedMenus[key] = { enabled: entry, label: def.label };
    } else if (entry && typeof entry === 'object') {
      const label = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : def.label;
      mergedMenus[key] = {
        enabled: entry.enabled !== undefined ? Boolean(entry.enabled) : def.enabled,
        label,
      };
    } else {
      mergedMenus[key] = { ...def };
    }
  }

  const pickString = (val: unknown, fallback: string): string =>
    typeof val === 'string' && val.trim() ? val.trim() : fallback;

  const rawNotif = input.notifications && typeof input.notifications === 'object' ? input.notifications : {};
  const pollMs = Number(rawNotif.pollIntervalMs);

  return {
    appName: pickString(input.appName, environment.projectTitle || 'BVA Drive'),
    companyName: pickString(input.companyName, 'Bharat Vasoya & Associates'),
    loginSubtitle: pickString(input.loginSubtitle, 'Secure Access to Your Cloud'),
    logoUrl: typeof input.logoUrl === 'string' ? input.logoUrl.trim() : 'bva-logo.png',
    showLogoInSidebar: input.showLogoInSidebar !== undefined ? Boolean(input.showLogoInSidebar) : true,
    showLogoInLogin: input.showLogoInLogin !== undefined ? Boolean(input.showLogoInLogin) : true,
    faviconUrl: pickString(input.faviconUrl, 'favicon.png'),
    apiUrl: trimTrailingSlash(pickString(input.apiUrl, environment.apiUrl)),
    webUrl: trimTrailingSlash(pickString(input.webUrl, environment.webUrl)),
    onlyOfficeApiUrl: pickString(input.onlyOfficeApiUrl, environment.onlyOfficeApiUrl),
    offiDocsUrl: pickString(input.offiDocsUrl, environment.offiDocsUrl),
    notifications: {
      enableWebPush: rawNotif.enableWebPush !== undefined ? Boolean(rawNotif.enableWebPush) : true,
      showOptInPrompt: rawNotif.showOptInPrompt !== undefined ? Boolean(rawNotif.showOptInPrompt) : true,
      soundEnabled: rawNotif.soundEnabled !== undefined ? Boolean(rawNotif.soundEnabled) : true,
      pollIntervalMs: Number.isFinite(pollMs) && pollMs >= 3000 ? pollMs : 10000,
    },
    menus: mergedMenus,
  };
}

let loadedRuntimeConfig: AppRuntimeConfig = mergeRuntimeAppConfig({});

export function applyDocumentBranding(cfg: AppRuntimeConfig): void {
  if (typeof document === 'undefined') return;

  if (cfg.appName) {
    document.title = cfg.appName;
  }

  if (cfg.faviconUrl) {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) {
      iconLink.href = cfg.faviconUrl;
    }
  }
}

/**
 * Loads `/app-config.json` before Angular bootstraps so all services receive
 * the party-specific API URL, branding, and menu configuration immediately.
 */
export async function loadRuntimeAppConfig(configPath = './app-config.json'): Promise<AppRuntimeConfig> {
  try {
    if (typeof fetch !== 'undefined') {
      const response = await fetch(configPath, { cache: 'no-store' });
      if (response.ok) {
        const json = await response.json();
        loadedRuntimeConfig = mergeRuntimeAppConfig(json);
      } else {
        loadedRuntimeConfig = mergeRuntimeAppConfig({});
      }
    }
  } catch (err) {
    console.warn('Could not load app-config.json, using default environment configuration.', err);
    loadedRuntimeConfig = mergeRuntimeAppConfig({});
  }

  applyDocumentBranding(loadedRuntimeConfig);
  return loadedRuntimeConfig;
}

@Injectable({
  providedIn: 'root',
})
export class AppConfigService {
  private readonly configSig = signal<AppRuntimeConfig>(loadedRuntimeConfig);

  readonly config = this.configSig.asReadonly();
  readonly appName = computed(() => this.configSig().appName);
  readonly companyName = computed(() => this.configSig().companyName);
  readonly loginSubtitle = computed(() => this.configSig().loginSubtitle);
  readonly logoUrl = computed(() => this.configSig().logoUrl);
  readonly showLogoInSidebar = computed(() => this.configSig().showLogoInSidebar);
  readonly showLogoInLogin = computed(() => this.configSig().showLogoInLogin);
  readonly apiUrl = computed(() => this.configSig().apiUrl);
  readonly webUrl = computed(() => this.configSig().webUrl);
  readonly onlyOfficeApiUrl = computed(() => this.configSig().onlyOfficeApiUrl);
  readonly offiDocsUrl = computed(() => this.configSig().offiDocsUrl);
  readonly notificationSettings = computed(() => this.configSig().notifications);

  setRuntimeConfig(raw: any): void {
    const merged = mergeRuntimeAppConfig(raw);
    loadedRuntimeConfig = merged;
    this.configSig.set(merged);
    applyDocumentBranding(merged);
  }

  isMenuEnabled(menuKey: string): boolean {
    const menus = this.configSig().menus;
    if (menuKey.startsWith('master_') && menus['masters']?.enabled === false) {
      return false;
    }
    const entry = menus[menuKey];
    return entry ? entry.enabled !== false : true;
  }

  getMenuLabel(menuKey: string, fallback?: string): string {
    const entry = this.configSig().menus[menuKey];
    return entry?.label || fallback || menuKey;
  }

  hasAnyMasterMenuEnabled(): boolean {
    if (!this.isMenuEnabled('masters')) {
      return false;
    }
    return MASTER_MENU_KEYS.some(key => this.isMenuEnabled(key));
  }

  /**
   * Maps permission moduleKey values (from permissions API) to app-config menu keys.
   */
  isModuleEnabled(moduleKey: string): boolean {
    if (moduleKey === 'files') {
      return DRIVE_MENU_KEYS.some(key => this.isMenuEnabled(key));
    }
    if (moduleKey === 'users') {
      return this.isMenuEnabled('admin');
    }
    return this.isMenuEnabled(moduleKey);
  }

  getModuleLabel(moduleKey: string, fallback?: string): string {
    if (moduleKey === 'users') {
      return this.getMenuLabel('admin', fallback);
    }
    return this.getMenuLabel(moduleKey, fallback);
  }

  getDefaultRoute(): string {
    const candidates: Array<{ key: string; route: string }> = [
      { key: 'files', route: '/files' },
      { key: 'tasks', route: '/tasks' },
      { key: 'followups', route: '/followups' },
      { key: 'library', route: '/library' },
      { key: 'shared', route: '/shared' },
      { key: 'recent', route: '/recent' },
      { key: 'starred', route: '/starred' },
      { key: 'trash', route: '/trash' },
      { key: 'history', route: '/user-history' },
      { key: 'admin', route: '/admin' },
    ];
    const match = candidates.find(c => this.isMenuEnabled(c.key));
    return match ? match.route : '/dashboard';
  }
}
