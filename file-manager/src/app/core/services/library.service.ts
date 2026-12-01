import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { LibraryItem, LibraryListResponse } from '../models/library.model';

@Injectable({
    providedIn: 'root'
})
export class LibraryService {
    private http = inject(HttpClient);
    private appConfig = inject(AppConfigService);

    private get API_BASE(): string {
        return `${this.appConfig.apiUrl()}/library`;
    }

    getItems(filters?: { type?: string; category?: string; search?: string }): Observable<LibraryListResponse> {
        let params = new HttpParams();
        if (filters?.type && filters.type !== 'all') {
            params = params.set('type', filters.type);
        }
        if (filters?.category && filters.category !== 'all') {
            params = params.set('category', filters.category);
        }
        if (filters?.search && filters.search.trim()) {
            params = params.set('search', filters.search.trim());
        }
        return this.http.get<LibraryListResponse>(`${this.API_BASE}/list.php`, { params });
    }

    uploadFile(formData: FormData): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/upload.php`, formData);
    }

    addLink(data: { title: string; externalUrl: string; description?: string; category?: string; tags?: string; userId?: number; userName?: string }): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/create_link.php`, data);
    }

    updateItem(data: { id: number; title: string; description?: string; category?: string; tags?: string; externalUrl?: string }): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/update.php`, data);
    }

    deleteItem(id: number): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/delete.php`, { id });
    }

    togglePin(id: number): Observable<any> {
        return this.http.post<any>(`${this.API_BASE}/toggle_pin.php`, { id });
    }

    getFileUrl(filePath?: string): string {
        if (!filePath) return '';
        if (filePath.startsWith('http://') || filePath.startsWith('https://')) {
            return filePath;
        }
        return `${this.appConfig.apiUrl()}/${filePath.replace(/^\/+/, '')}`;
    }
}
