import { Component, ElementRef, EventEmitter, HostListener, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IconsModule } from '../../core/modules/icons.module';

@Component({
  selector: 'app-date-range-filter',
  standalone: true,
  imports: [CommonModule, FormsModule, IconsModule],
  template: `
    <div class="relative inline-block">
      <!-- Trigger Button -->
      <button
        type="button"
        (click)="toggleOpen($event)"
        class="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 whitespace-nowrap"
        [ngClass]="
          preset !== 'All'
            ? 'border-blue-400 dark:border-blue-500 text-blue-700 dark:text-blue-300 bg-blue-50/40 dark:bg-blue-950/30'
            : 'border-gray-200 dark:border-gray-600'
        "
      >
        <lucide-icon name="calendar" class="h-3.5 w-3.5 shrink-0" [ngClass]="preset !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400'"></lucide-icon>
        <span class="truncate max-w-[155px]">{{ getTriggerLabel() }}</span>
        <lucide-icon name="chevron-down" class="h-3.5 w-3.5 text-gray-400 shrink-0 transition-transform duration-150" [class.rotate-180]="isOpen()"></lucide-icon>
      </button>

      <!-- Single-Column Date Presets + Custom Range Popover -->
      @if (isOpen()) {
        <div
          class="absolute left-0 xl:left-auto xl:right-0 mt-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl z-40 overflow-hidden animate-in fade-in zoom-in-95 duration-150 w-56"
          [class.w-64]="showCustomRange()"
          (click)="$event.stopPropagation()"
        >
          <div class="max-h-72 overflow-y-auto py-1.5">
            @for (item of datePresets; track item.value) {
              <button
                type="button"
                (click)="onPresetClick(item.value)"
                class="w-full text-left px-4 py-2 text-xs sm:text-sm transition flex items-center justify-between"
                [ngClass]="
                  isPresetSelected(item.value)
                    ? 'bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                    : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                "
              >
                <span>{{ item.label }}</span>
              </button>
            }
          </div>

          <!-- Custom Range Panel (Revealed when Custom Range is clicked/active) -->
          @if (showCustomRange()) {
            <div class="p-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 space-y-2.5">
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">From Date</label>
                  <input
                    type="date"
                    [(ngModel)]="draftFrom"
                    [max]="draftTo || null"
                    class="w-full px-2 py-1 text-xs border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">To Date</label>
                  <input
                    type="date"
                    [(ngModel)]="draftTo"
                    [min]="draftFrom || null"
                    class="w-full px-2 py-1 text-xs border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div class="flex items-center justify-end gap-2">
                <button
                  type="button"
                  (click)="clearCustomRange()"
                  class="px-2.5 py-1 text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-md transition"
                >
                  Clear
                </button>
                <button
                  type="button"
                  [disabled]="!draftFrom && !draftTo"
                  (click)="applyCustomRange()"
                  class="px-3 py-1 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md transition"
                >
                  Apply
                </button>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class DateRangeFilterComponent {
  private elRef = inject(ElementRef<HTMLElement>);

  @Input() preset: string = 'All';
  @Input() dateFrom: string = '';
  @Input() dateTo: string = '';
  @Input() overdueThresholdDays: number = 7;

  @Output() rangeChange = new EventEmitter<{ preset: string; dateFrom: string; dateTo: string }>();

  isOpen = signal(false);
  showCustomRange = signal(false);
  draftFrom = '';
  draftTo = '';

  get datePresets(): Array<{ label: string; value: string }> {
    const days = Number.isFinite(this.overdueThresholdDays) ? this.overdueThresholdDays : 7;
    const thresholdLabel = `Overdue > ${days} ${days === 1 ? 'Day' : 'Days'}`;
    return [
      { label: 'All Dates', value: 'All' },
      { label: 'Today', value: 'Today' },
      { label: 'This Week', value: 'This Week' },
      { label: 'Last 7 Days', value: 'Last 7 Days' },
      { label: 'Last 15 Days', value: 'Last 15 Days' },
      { label: 'Last 30 Days', value: 'Last 30 Days' },
      { label: 'Overdue', value: 'Overdue' },
      { label: thresholdLabel, value: 'Overdue > Threshold' },
      { label: 'No Due Date', value: 'No Date' },
      { label: 'Custom Range', value: 'Custom Range' },
    ];
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.isOpen() && !this.elRef.nativeElement.contains(event.target as Node)) {
      this.isOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.isOpen.set(false);
  }

  toggleOpen(event: Event) {
    event.stopPropagation();
    const next = !this.isOpen();
    this.isOpen.set(next);
    if (next) {
      this.draftFrom = this.dateFrom || '';
      this.draftTo = this.dateTo || '';
      this.showCustomRange.set(this.preset === 'Custom Range');
    }
  }

  isPresetSelected(value: string): boolean {
    if (value === 'Custom Range') {
      return this.preset === 'Custom Range' || this.showCustomRange();
    }
    return this.preset === value && !this.showCustomRange();
  }

  selectPreset(value: string) {
    this.showCustomRange.set(false);
    this.draftFrom = '';
    this.draftTo = '';
    this.rangeChange.emit({ preset: value, dateFrom: '', dateTo: '' });
    this.isOpen.set(false);
  }

  onPresetClick(value: string) {
    if (value === 'Custom Range') {
      this.showCustomRange.set(true);
      this.draftFrom = this.dateFrom || '';
      this.draftTo = this.dateTo || '';
      return;
    }
    this.selectPreset(value);
  }

  applyCustomRange() {
    if (!this.draftFrom && !this.draftTo) return;
    this.rangeChange.emit({
      preset: 'Custom Range',
      dateFrom: this.draftFrom || '',
      dateTo: this.draftTo || '',
    });
    this.isOpen.set(false);
  }

  clearCustomRange() {
    this.draftFrom = '';
    this.draftTo = '';
    this.showCustomRange.set(false);
    this.rangeChange.emit({ preset: 'All', dateFrom: '', dateTo: '' });
    this.isOpen.set(false);
  }

  getTriggerLabel(): string {
    if (this.preset === 'Custom Range') {
      if (this.dateFrom && this.dateTo) {
        return `${this.formatShortDate(this.dateFrom)} - ${this.formatShortDate(this.dateTo)}`;
      }
      if (this.dateFrom) return `From ${this.formatShortDate(this.dateFrom)}`;
      if (this.dateTo) return `Up to ${this.formatShortDate(this.dateTo)}`;
      return 'Custom Range';
    }
    if (this.preset === 'Overdue > Threshold' || this.preset === 'Overdue > 7 Days') {
      const days = Number.isFinite(this.overdueThresholdDays) ? this.overdueThresholdDays : 7;
      return `Overdue > ${days} ${days === 1 ? 'Day' : 'Days'}`;
    }
    const found = this.datePresets.find((p) => p.value === this.preset);
    return found ? found.label : this.preset || 'All Dates';
  }

  private formatShortDate(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
}
