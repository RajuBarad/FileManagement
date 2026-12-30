import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject, forkJoin, of } from 'rxjs';
import { Task, CreateTaskRequest } from '../models/task.model';
import { map, catchError, tap } from 'rxjs/operators';
import { AuthService } from './auth.service';
import { AppConfigService } from './app-config.service';
import { getOverdueMoreThanDaysTasksForUser, normalizeOverdueThresholdDays, normalizeToLocalMidnight } from '../utils/task-filters.util';

@Injectable({
    providedIn: 'root'
})
export class TaskService {
    private http = inject(HttpClient);
    private authService = inject(AuthService);
    private appConfig = inject(AppConfigService);

    private get API_BASE(): string {
        return `${this.appConfig.apiUrl()}/tasks`;
    }

    // Global Modal State
    private openModalSource = new Subject<{ mode: 'create' | 'edit' | 'comments', task?: Task, initialStatus?: string }>();
    public modalRequest$ = this.openModalSource.asObservable();

    // Refresh Trigger for Dashboard
    private refreshParamsSource = new Subject<void>();
    public refreshTasks$ = this.refreshParamsSource.asObservable();

    // Global Overdue Alerts (Created By or Assigned To Current User)
    private readonly OVERDUE_DAYS_CACHE_KEY = 'task_overdue_alert_days';
    public overdueAlertThresholdDays = signal<number>(this.readCachedOverdueDays());
    public creatorOverdue7DaysTasks = signal<Task[]>([]);
    public overdueAlertModalOpen = signal<boolean>(false);
    private lastAutoCheckedUserId: string | null = null;
    private cachedAlertSourceTasks: Task[] | null = null;
    private cachedAlertSections?: { id: string; isCompletedSection?: boolean }[];

    private readCachedOverdueDays(): number {
        try {
            if (typeof localStorage === 'undefined') return 7;
            const raw = localStorage.getItem(this.OVERDUE_DAYS_CACHE_KEY);
            return raw !== null ? normalizeOverdueThresholdDays(raw, 7) : 7;
        } catch {
            return 7;
        }
    }

    private setCachedOverdueDays(days: number) {
        const normalized = normalizeOverdueThresholdDays(days, 7);
        this.overdueAlertThresholdDays.set(normalized);
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(this.OVERDUE_DAYS_CACHE_KEY, String(normalized));
            }
        } catch {
            // ignore storage errors
        }
    }

    fetchOverdueAlertThreshold(): Observable<number> {
        return this.http.get<{ status: string; overdueAlertDays: number }>(`${this.API_BASE}/overdue_config.php`).pipe(
            map((res) => normalizeOverdueThresholdDays(res?.overdueAlertDays, 7)),
            tap((days) => {
                this.setCachedOverdueDays(days);
                if (this.cachedAlertSourceTasks) {
                    this.syncCreatorOverdueAlerts(this.cachedAlertSourceTasks, false, this.cachedAlertSections);
                }
            }),
            catchError(() => of(this.overdueAlertThresholdDays()))
        );
    }

    saveOverdueAlertThreshold(days: number): Observable<any> {
        const userId = this.authService.currentUser()?.id;
        const normalized = normalizeOverdueThresholdDays(days, 7);
        return this.http.post<any>(`${this.API_BASE}/overdue_config.php`, {
            userId,
            overdueAlertDays: normalized,
        }).pipe(
            tap((res) => {
                const saved = normalizeOverdueThresholdDays(res?.overdueAlertDays ?? normalized, 7);
                this.setCachedOverdueDays(saved);
                if (this.cachedAlertSourceTasks) {
                    this.syncCreatorOverdueAlerts(this.cachedAlertSourceTasks, false, this.cachedAlertSections);
                }
            })
        );
    }

    openModal(mode: 'create' | 'edit' | 'comments', task?: Task, initialStatus?: string) {
        this.openModalSource.next({ mode, task, initialStatus });
    }

    openOverdueAlertModal() {
        this.overdueAlertModalOpen.set(true);
    }

    closeOverdueAlertModal() {
        this.overdueAlertModalOpen.set(false);
    }

    resetOverdueAlertSession() {
        this.lastAutoCheckedUserId = null;
        this.cachedAlertSourceTasks = null;
        this.creatorOverdue7DaysTasks.set([]);
        this.overdueAlertModalOpen.set(false);
    }

    getCompletedSectionIds(sections?: { id: string; isCompletedSection?: boolean }[]): Set<string> {
        const list = sections && sections.length > 0 ? sections : this.getBoardSections();
        const set = new Set<string>(['Done', 'Completed']);
        for (const sec of list) {
            if (sec.isCompletedSection || sec.id === 'Done' || sec.id === 'Completed') {
                set.add(sec.id);
            }
        }
        return set;
    }

    syncCreatorOverdueAlerts(
        tasks: Task[],
        autoOpenOnLoginOrLoad: boolean = false,
        sections?: { id: string; isCompletedSection?: boolean }[]
    ) {
        const me = this.authService.currentUser();
        if (!me) {
            this.resetOverdueAlertSession();
            return;
        }

        this.cachedAlertSourceTasks = tasks;
        if (sections) {
            this.cachedAlertSections = sections;
        }

        const completedIds = this.getCompletedSectionIds(sections);
        const flagged = getOverdueMoreThanDaysTasksForUser(
            tasks,
            me.id,
            this.overdueAlertThresholdDays(),
            completedIds
        );
        this.creatorOverdue7DaysTasks.set(flagged);

        if (autoOpenOnLoginOrLoad && this.lastAutoCheckedUserId !== String(me.id)) {
            this.lastAutoCheckedUserId = String(me.id);
            if (flagged.length > 0) {
                this.overdueAlertModalOpen.set(true);
            }
        }
    }

    loadCreatorOverdueAlerts(autoOpenOnLoginOrLoad: boolean = false) {
        const me = this.authService.currentUser();
        if (!me) {
            this.resetOverdueAlertSession();
            return;
        }

        forkJoin({
            threshold: this.fetchOverdueAlertThreshold(),
            sections: this.fetchBoardSections().pipe(catchError(() => of(this.getBoardSections()))),
            tasks: this.getTasks(false, 'MY_TASKS').pipe(catchError(() => of([] as Task[])))
        }).subscribe(({ sections, tasks }) => {
            this.syncCreatorOverdueAlerts(tasks, autoOpenOnLoginOrLoad, sections);
        });
    }

    triggerRefresh() {
        this.refreshParamsSource.next();
    }

    readonly defaultSections = [
        { id: 'Pending', name: 'To Do', color: 'gray', isCompletedSection: false },
        { id: 'In Progress', name: 'In Progress', color: 'blue', isCompletedSection: false },
        { id: 'Review', name: 'Review', color: 'purple', isCompletedSection: false },
        { id: 'Done', name: 'Done', color: 'green', isCompletedSection: true }
    ];

    fetchBoardSections(): Observable<any[]> {
        return this.http.get<any[]>(`${this.API_BASE}/sections.php`).pipe(
            map(sections => {
                if (sections && sections.length > 0) {
                    localStorage.setItem('task_board_sections', JSON.stringify(sections));
                }
                return sections;
            })
        );
    }

    getBoardSections(): { id: string; name: string; color: string; isCustom?: boolean; isCompletedSection?: boolean }[] {
        try {
            const stored = localStorage.getItem('task_board_sections');
            if (stored) {
                return JSON.parse(stored);
            }
        } catch {}
        return this.defaultSections;
    }

    saveBoardSections(sections: { id: string; name: string; color: string; isCustom?: boolean; isCompletedSection?: boolean }[]) {
        localStorage.setItem('task_board_sections', JSON.stringify(sections));
        this.http.post(`${this.API_BASE}/sections.php`, sections).subscribe({
            error: (err) => console.error('Failed to sync board sections to backend', err)
        });
    }

    getCustomSections(): string[] {
        return this.getBoardSections().map(s => s.name);
    }

    getTasks(showArchived: boolean = false, targetUserId?: string): Observable<Task[]> {
        const userId = this.authService.currentUser()?.id;
        const targetParam = targetUserId && targetUserId !== 'MY_TASKS' ? `&targetUserId=${encodeURIComponent(targetUserId)}` : '';
        return this.http.get<any[]>(`${this.API_BASE}/list.php?userId=${userId}&showArchived=${showArchived}${targetParam}`).pipe(
            map(tasks => tasks.map(t => ({
                ...t,
                dueDate: t.dueDate ? (normalizeToLocalMidnight(t.dueDate) ?? new Date(t.dueDate)) : undefined,
                createdAt: new Date(t.createdAt),
                updatedAt: t.updatedAt ? new Date(t.updatedAt) : undefined,
                completedAt: t.completedAt ? new Date(t.completedAt) : undefined
            })))
        );
    }

    createTask(task: CreateTaskRequest): Observable<any> {
        return this.http.post(`${this.API_BASE}/create.php`, task);
    }

    updateStatus(taskId: string, status: string): Observable<any> {
        return this.http.post(`${this.API_BASE}/update_status.php`, { taskId, status });
    }

    deleteTask(taskId: string): Observable<any> {
        return this.http.get(`${this.API_BASE}/delete.php?id=${taskId}`);
    }

    updateTask(task: any): Observable<any> {
        return this.http.post(`${this.API_BASE}/update.php`, task);
    }

    getComments(taskId: string): Observable<any[]> {
        return this.http.get<any[]>(`${this.API_BASE}/get_comments.php?taskId=${taskId}`).pipe(
            map(comments => comments.map(c => ({
                ...c,
                createdAt: new Date(c.createdAt)
            })))
        );
    }

    addComment(taskId: string, userId: string, content: string): Observable<any> {
        return this.http.post(`${this.API_BASE}/add_comment.php`, { taskId, userId, content });
    }

    attachFile(taskId: string, fileId: string): Observable<any> {
        return this.http.post(`${this.API_BASE}/attach_file.php`, { taskId, fileId });
    }

    getAttachments(taskId: string): Observable<any[]> {
        return this.http.get<any[]>(`${this.API_BASE}/get_attachments.php?taskId=${taskId}`).pipe(
            map(files => files.map(f => ({
                ...f,
                createdAt: new Date(f.createdAt)
            })))
        );
    }

    removeAttachment(attachmentId: string): Observable<any> {
        return this.http.get(`${this.API_BASE}/remove_attachment.php?id=${attachmentId}`);
    }

    getSubTasks(parentTaskId: string): Observable<Task[]> {
        return this.http.get<any[]>(`${this.API_BASE}/get_subtasks.php?parentTaskId=${parentTaskId}`).pipe(
            map(tasks => tasks.map(t => ({
                ...t,
                dueDate: t.dueDate ? (normalizeToLocalMidnight(t.dueDate) ?? new Date(t.dueDate)) : undefined,
                createdAt: new Date(t.createdAt),
                updatedAt: t.updatedAt ? new Date(t.updatedAt) : undefined,
                completedAt: t.completedAt ? new Date(t.completedAt) : undefined
            })))
        );
    }

    getUserTaskStats(): Observable<any[]> {
        return this.http.get<any[]>(`${this.API_BASE}/user_task_stats.php`);
    }

    getHierarchyTasksList(): Observable<any[]> {
        return this.http.get<any[]>(`${this.API_BASE}/hierarchy_tasks_list.php`);
    }
}
