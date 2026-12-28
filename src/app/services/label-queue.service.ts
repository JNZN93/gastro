import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router } from '@angular/router';
import { catchError, EMPTY, filter, of, Subject, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { GlobalService } from '../global.service';
import { readStoredRole } from '../pwa/session-role';

/** Anzahl der Artikel, deren Etikett gedruckt werden muss: neu angelegt oder Preis geändert. */
@Injectable({ providedIn: 'root' })
export class LabelQueueService {
  readonly count = signal(0);
  private readonly refresh$ = new Subject<void>();

  constructor(private http: HttpClient, private globalService: GlobalService, router: Router) {
    // switchMap: eine ältere, langsame Antwort überschreibt nie den neueren Stand
    this.refresh$.pipe(switchMap(() => this.loadCount())).subscribe(({ count }) => this.count.set(count));

    router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => this.refresh());
    window.addEventListener('focus', () => this.refresh());
  }

  refresh(): void {
    this.refresh$.next();
  }

  private loadCount() {
    const token = localStorage.getItem('token');
    const role = this.globalService.getUserRole() || readStoredRole();
    if (!token || (role !== 'admin' && role !== 'employee')) {
      return of({ count: 0 });
    }
    return this.http.get<{ count: number }>(`${environment.apiUrl}/api/products/label-reprint-count`, {
      headers: { Authorization: `Bearer ${token}` },
    }).pipe(catchError(() => EMPTY)); // Badge ist Beiwerk: bei Fehlern den letzten Stand behalten
  }
}
