import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { AppConfigService } from '../services/app-config.service';

export const adminGuard: CanActivateFn = (route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const appConfig = inject(AppConfigService);

    if (!appConfig.isMenuEnabled('admin')) {
        return router.createUrlTree([appConfig.getDefaultRoute()]);
    }

    if (auth.isAuthenticated() && auth.isAdmin()) {
        return true;
    }

    // Not admin? redirect to default enabled route
    if (auth.isAuthenticated()) {
        return router.createUrlTree([appConfig.getDefaultRoute()]);
    }

    return router.createUrlTree(['/login']);
};
