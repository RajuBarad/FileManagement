import { Injectable, signal } from '@angular/core';

@Injectable({
    providedIn: 'root'
})
export class LayoutService {
    private readonly SIDEBAR_COLLAPSED_KEY = 'sidebar_collapsed';

    isMobileSidebarOpen = signal(false);
    isDesktopSidebarCollapsed = signal(this.readDesktopCollapsed());
    isChatOpen = signal(false);

    private readDesktopCollapsed(): boolean {
        try {
            if (typeof localStorage === 'undefined') return false;
            return localStorage.getItem(this.SIDEBAR_COLLAPSED_KEY) === 'true';
        } catch {
            return false;
        }
    }

    toggleSidebar() {
        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        if (isMobile) {
            this.isMobileSidebarOpen.update(v => !v);
            return;
        }
        this.isDesktopSidebarCollapsed.update(v => {
            const next = !v;
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(this.SIDEBAR_COLLAPSED_KEY, String(next));
                }
            } catch {}
            return next;
        });
    }

    closeSidebar() {
        this.isMobileSidebarOpen.set(false);
    }

    toggleChat() {
        this.isChatOpen.update(v => !v);
    }

    closeChat() {
        this.isChatOpen.set(false);
    }
}
