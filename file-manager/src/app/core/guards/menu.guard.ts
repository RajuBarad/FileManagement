import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AppConfigService } from '../services/app-config.service';

export const menuGuard: CanActivateFn = (route) => {
  const appConfig = inject(AppConfigService);
  const router = inject(Router);
  const menuKey = (route.data?.['menuKey'] || route.data?.['moduleKey']) as string | undefined;

  if (!menuKey || appConfig.isMenuEnabled(menuKey)) {
    return true;
  }

  return router.createUrlTree([appConfig.getDefaultRoute()]);
};
