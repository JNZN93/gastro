import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { catchError, EMPTY, filter, of, Subject, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { GlobalService } from '../global.service';
import { readStoredRole } from '../pwa/session-role';

/** Anzahl der Artikel, die der Admin zum Zählen vorgemerkt hat (Inventur, Reiter "Zu zählen"). */
@Injectable({ providedIn: 'root' })
export class CountRequestService {
  readonly count = signal(0);
  private readonly refresh$ = new Subject<void>();

  constructor(private http: HttpClient, private globalService: GlobalService, router: Router) {
    // switchMap: eine ältere, langsame Antwort überschreibt nie den neueren Stand
    this.refresh$.pipe(switchMap(() => this.loadRequests())).subscribe((requests) => this.count.set(requests.length));

    router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => this.refresh());
    window.addEventListener('focus', () => this.refresh());
  }

  refresh(): void {
    this.refresh$.next();
  }

  private loadRequests() {
    const token = localStorage.getItem('token');
    const role = this.globalService.getUserRole() || readStoredRole();
    if (!token || (role !== 'admin' && role !== 'employee')) {
      return of([]);
    }
    return this.http.get<unknown[]>(`${environment.apiUrl}/api/inventory/count-requests`, {
      headers: { Authorization: `Bearer ${token}` },
    }).pipe(catchError(() => EMPTY)); // Badge ist Beiwerk: bei Fehlern den letzten Stand behalten
  }
}
