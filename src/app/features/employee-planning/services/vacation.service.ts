import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { AbsenceDayResult, AbsenceType, VacationEntry } from '../models/vacation.model';
import { WorkDay } from '../models/schedule.model';
import { HolidayService } from './holiday.service';

const STORAGE_KEY = 'employee-planning:vacations';
const CARRYOVER_STORAGE_KEY = 'employee-planning:vacation-carryover';

interface VacationCarryoverEntry {
  employeeId: string;
  year: number;
  days: number;
}

/**
 * Verwaltet bezahlten Urlaub und unbezahltes Arbeitsfrei pro Mitarbeiter.
 */
@Injectable({ providedIn: 'root' })
export class VacationService {
  private readonly vacationsSubject = new BehaviorSubject<VacationEntry[]>(this.loadFromStorage());
  private readonly carryoverSubject = new BehaviorSubject<VacationCarryoverEntry[]>(
    this.loadCarryoverFromStorage()
  );

  readonly vacations$: Observable<VacationEntry[]> = this.vacationsSubject.asObservable();
  readonly carryover$: Observable<VacationCarryoverEntry[]> = this.carryoverSubject.asObservable();

  constructor(private readonly holidayService: HolidayService) {}

  getAbsenceType(employeeId: string, date: Date): AbsenceType | null {
    const key = this.formatDateKey(date);
    const entry = this.vacationsSubject.value.find(
      (item) => item.employeeId === employeeId && item.date === key
    );
    return entry?.type ?? null;
  }

  isPaidVacationDay(employeeId: string, date: Date): boolean {
    return this.getAbsenceType(employeeId, date) === 'paid';
  }

  isUnpaidDayOff(employeeId: string, date: Date): boolean {
    return this.getAbsenceType(employeeId, date) === 'unpaid';
  }

  isSickDay(employeeId: string, date: Date): boolean {
    return this.getAbsenceType(employeeId, date) === 'sick';
  }

  /** @deprecated Verwende isPaidVacationDay */
  isVacationDay(employeeId: string, date: Date): boolean {
    return this.isPaidVacationDay(employeeId, date);
  }

  getUsedPaidVacationDaysForYear(employeeId: string, year: number): number {
    const prefix = `${year}-`;
    return this.vacationsSubject.value.filter(
      (entry) => entry.employeeId === employeeId && entry.type === 'paid' && entry.date.startsWith(prefix)
    ).length;
  }

  getRemainingPaidVacationDays(employeeId: string, year: number, annualAllowance: number): number {
    return Math.max(0, annualAllowance - this.getUsedPaidVacationDaysForYear(employeeId, year));
  }

  /** Resturlaub aus dem Vorjahr, der im genannten Jahr zusätzlich zum Soll verplant werden darf. */
  getCarryoverVacationDays(employeeId: string, year: number): number {
    const entry = this.carryoverSubject.value.find(
      (item) => item.employeeId === employeeId && item.year === year
    );
    return entry?.days ?? 0;
  }

  setCarryoverVacationDays(employeeId: string, year: number, days: number): void {
    const normalized = Number.isFinite(days) ? Math.max(0, Math.round(days)) : 0;
    const next = this.carryoverSubject.value.filter(
      (item) => !(item.employeeId === employeeId && item.year === year)
    );
    if (normalized > 0) {
      next.push({ employeeId, year, days: normalized });
    }
    this.persistCarryover(next);
  }

  /** Soll-Urlaubstage plus Resturlaub aus dem Vorjahr. */
  getEffectivePaidVacationAllowance(
    employeeId: string,
    year: number,
    annualVacationDays: number
  ): number {
    const annual = Number.isFinite(annualVacationDays) ? Math.max(0, annualVacationDays) : 0;
    return annual + this.getCarryoverVacationDays(employeeId, year);
  }

  paidVacationBlockedMessage(employeeId: string, year: number): string {
    if (this.getCarryoverVacationDays(employeeId, year) > 0) {
      return 'Kein bezahlter Urlaub mehr verfügbar. Soll-Urlaub und Resturlaub aus dem Vorjahr sind verplant.';
    }
    return 'Kein bezahlter Urlaub mehr verfügbar. Soll-Urlaubstage sind verplant. Resturlaub aus dem Vorjahr kann im Kalender ergänzt werden.';
  }

  canAddPaidVacation(employeeId: string, year: number, annualAllowance: number): boolean {
    return this.getRemainingPaidVacationDays(employeeId, year, annualAllowance) > 0;
  }

  getAbsenceCountForMonth(
    employeeId: string,
    year: number,
    month: number,
    type?: AbsenceType
  ): number {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    return this.vacationsSubject.value.filter((entry) => {
      if (entry.employeeId !== employeeId || !entry.date.startsWith(prefix)) {
        return false;
      }
      return type ? entry.type === type : true;
    }).length;
  }

  getVacationCountForMonth(employeeId: string, year: number, month: number): number {
    return this.getAbsenceCountForMonth(employeeId, year, month, 'paid');
  }

  applyDaySelection(
    employeeId: string,
    date: Date,
    selectedType: AbsenceType,
    annualAllowance: number
  ): AbsenceDayResult {
    const key = this.formatDateKey(date);
    const year = date.getFullYear();
    const vacations = [...this.vacationsSubject.value];
    const index = vacations.findIndex(
      (entry) => entry.employeeId === employeeId && entry.date === key
    );

    if (index >= 0) {
      const current = vacations[index];
      if (current.type === selectedType) {
        vacations.splice(index, 1);
        this.persist(vacations);
        return { action: 'removed' };
      }

      if (selectedType === 'paid' && !this.canAddPaidVacation(employeeId, year, annualAllowance)) {
        return { action: 'blocked', reason: 'quota_exceeded' };
      }

      vacations[index] = { ...current, type: selectedType };
      this.persist(vacations);
      return { action: 'changed', type: selectedType };
    }

    if (selectedType === 'paid' && !this.canAddPaidVacation(employeeId, year, annualAllowance)) {
      return { action: 'blocked', reason: 'quota_exceeded' };
    }

    vacations.push({ employeeId, date: key, type: selectedType });
    this.persist(vacations);
    return { action: 'added', type: selectedType };
  }

  /** Setzt oder entfernt die Abwesenheit an einem Tag (ohne Toggle-Verhalten). */
  setAbsenceForDay(
    employeeId: string,
    date: Date,
    type: AbsenceType | null,
    annualAllowance: number
  ): AbsenceDayResult {
    const key = this.formatDateKey(date);
    const year = date.getFullYear();
    const current = this.getAbsenceType(employeeId, date);

    if (type === current) {
      return { action: 'unchanged' };
    }

    const vacations = [...this.vacationsSubject.value];
    const index = vacations.findIndex(
      (entry) => entry.employeeId === employeeId && entry.date === key
    );

    if (type === null) {
      if (index < 0) {
        return { action: 'unchanged' };
      }
      vacations.splice(index, 1);
      this.persist(vacations);
      return { action: 'removed' };
    }

    if (type === 'paid' && current !== 'paid' && !this.canAddPaidVacation(employeeId, year, annualAllowance)) {
      return { action: 'blocked', reason: 'quota_exceeded' };
    }

    if (index >= 0) {
      vacations[index] = { ...vacations[index], type };
      this.persist(vacations);
      return { action: 'changed', type };
    }

    vacations.push({ employeeId, date: key, type });
    this.persist(vacations);
    return { action: 'added', type };
  }

  clearAbsenceDaysForMonth(employeeId: string, year: number, month: number): void {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    const vacations = this.vacationsSubject.value.filter(
      (entry) => !(entry.employeeId === employeeId && entry.date.startsWith(prefix))
    );
    this.persist(vacations);
  }

  /** Entfernt nur unbezahltes Arbeitsfrei im Monat, Urlaub und Krankheit bleiben. */
  clearUnpaidDaysForMonth(employeeId: string, year: number, month: number): void {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`;
    const vacations = this.vacationsSubject.value.filter(
      (entry) =>
        !(
          entry.employeeId === employeeId &&
          entry.date.startsWith(prefix) &&
          entry.type === 'unpaid'
        )
    );
    this.persist(vacations);
  }

  /**
   * Ungeplante Werktage (0 Stunden) als Frei speichern.
   * Tage mit Stunden verlieren ein automatisches Frei.
   * Urlaub, Krankheit, Sonntag und Feiertag bleiben unangetastet.
   */
  syncUnpaidDaysForUnplannedWorkDays(employeeId: string, workDays: WorkDay[]): void {
    const unpaidKeys = new Set<string>();
    const clearUnpaidKeys = new Set<string>();

    for (const day of workDays) {
      if (day.isSunday || day.isHoliday || day.isVacation || day.isSick) {
        continue;
      }
      const key = this.formatDateKey(day.date);
      if (day.plannedHours > 0) {
        clearUnpaidKeys.add(key);
      } else {
        unpaidKeys.add(key);
      }
    }

    const vacations = this.vacationsSubject.value.filter((entry) => {
      if (entry.employeeId !== employeeId || entry.type !== 'unpaid') {
        return true;
      }
      return !clearUnpaidKeys.has(entry.date);
    });

    const existingUnpaid = new Set(
      vacations
        .filter((entry) => entry.employeeId === employeeId && entry.type === 'unpaid')
        .map((entry) => entry.date)
    );
    const blockedKeys = new Set(
      vacations
        .filter(
          (entry) =>
            entry.employeeId === employeeId && (entry.type === 'paid' || entry.type === 'sick')
        )
        .map((entry) => entry.date)
    );

    for (const key of unpaidKeys) {
      if (existingUnpaid.has(key) || blockedKeys.has(key)) {
        continue;
      }
      vacations.push({ employeeId, date: key, type: 'unpaid' });
    }

    this.persist(vacations);
  }

  clearVacationDaysForMonth(employeeId: string, year: number, month: number): void {
    this.clearAbsenceDaysForMonth(employeeId, year, month);
  }

  formatDateKey(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  parseDateKey(key: string): Date {
    const [year, month, day] = key.split('-').map(Number);
    return this.holidayService.createLocalDate(year, month, day);
  }

  private persist(vacations: VacationEntry[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vacations));
    this.vacationsSubject.next(vacations);
  }

  private persistCarryover(entries: VacationCarryoverEntry[]): void {
    localStorage.setItem(CARRYOVER_STORAGE_KEY, JSON.stringify(entries));
    this.carryoverSubject.next(entries);
  }

  private loadCarryoverFromStorage(): VacationCarryoverEntry[] {
    try {
      const raw = localStorage.getItem(CARRYOVER_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw) as VacationCarryoverEntry[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(
          (entry) =>
            typeof entry?.employeeId === 'string' &&
            Number.isFinite(entry.year) &&
            Number.isFinite(entry.days)
        )
        .map((entry) => ({
          employeeId: entry.employeeId,
          year: entry.year,
          days: Math.max(0, Math.round(entry.days)),
        }))
        .filter((entry) => entry.days > 0);
    } catch {
      return [];
    }
  }

  private loadFromStorage(): VacationEntry[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw) as Array<VacationEntry & { type?: AbsenceType }>;
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.map((entry) => ({
        employeeId: entry.employeeId,
        date: entry.date,
        type: entry.type ?? 'paid',
      }));
    } catch {
      return [];
    }
  }
}
