import { describe, it, expect } from 'vitest';
import { AppConfigService, mergeRuntimeAppConfig } from './app-config.service';

describe('AppConfigService & mergeRuntimeAppConfig', () => {
  it('merges party branding, custom API URL, and menu toggles/labels cleanly', () => {
    const merged = mergeRuntimeAppConfig({
      appName: 'Party Two Drive',
      companyName: 'Party Two Ltd',
      logoUrl: 'party2-logo.png',
      apiUrl: 'https://api.party2.com/',
      menus: {
        tasks: { enabled: false, label: 'Work Items' },
        library: false,
        master_invoice: { enabled: false },
        master_client: { enabled: true, label: 'Customers' },
      },
    });

    expect(merged.appName).toBe('Party Two Drive');
    expect(merged.companyName).toBe('Party Two Ltd');
    expect(merged.logoUrl).toBe('party2-logo.png');
    expect(merged.apiUrl).toBe('https://api.party2.com');
    expect(merged.menus['tasks']).toEqual({ enabled: false, label: 'Work Items' });
    expect(merged.menus['library']).toEqual({ enabled: false, label: 'Library' });
    expect(merged.menus['master_invoice']).toEqual({ enabled: false, label: 'Invoice / Bill Master' });
    expect(merged.menus['master_client']).toEqual({ enabled: true, label: 'Customers' });
    expect(merged.menus['files']).toEqual({ enabled: true, label: 'My Drive' });
  });

  it('disables all master_* menus when parent masters menu is disabled and computes fallback default route', () => {
    const svc = new AppConfigService();
    svc.setRuntimeConfig({
      menus: {
        files: false,
        tasks: true,
        masters: false,
        master_country: true,
      },
    });

    expect(svc.isMenuEnabled('files')).toBe(false);
    expect(svc.isMenuEnabled('tasks')).toBe(true);
    expect(svc.isMenuEnabled('masters')).toBe(false);
    expect(svc.isMenuEnabled('master_country')).toBe(false);
    expect(svc.hasAnyMasterMenuEnabled()).toBe(false);
    expect(svc.getDefaultRoute()).toBe('/tasks');
  });

  it('maps permission module keys to menu config enable/disable and custom labels', () => {
    const svc = new AppConfigService();
    svc.setRuntimeConfig({
      menus: {
        files: false,
        shared: false,
        recent: false,
        starred: false,
        trash: false,
        tasks: { enabled: true, label: 'Work Board' },
        admin: { enabled: false, label: 'Team Setup' },
        master_client: { enabled: true, label: 'Customers' },
      },
    });

    expect(svc.isModuleEnabled('files')).toBe(false);
    expect(svc.isModuleEnabled('tasks')).toBe(true);
    expect(svc.getModuleLabel('tasks', 'Tasks Dashboard')).toBe('Work Board');
    expect(svc.isModuleEnabled('users')).toBe(false);
    expect(svc.getModuleLabel('master_client', 'Client Master')).toBe('Customers');
  });
});
