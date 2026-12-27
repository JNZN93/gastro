import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface TwoFactorStatus {
  /** Auf dem Server freigeschaltet. */
  available: boolean;
  /** Code-Abfrage ist für alle vorübergehend ausgesetzt. */
  suspended: boolean;
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

export interface TwoFactorLogin {
  token: string;
  role: string;
  usedRecoveryCode: boolean;
}

@Injectable({ providedIn: 'root' })
export class TwoFactorService {
  private readonly api = `${environment.apiUrl}/api`;

  constructor(private http: HttpClient) {}

  private get options() {
    return { headers: new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token')}` }) };
  }

  completeLogin(challengeToken: string, code: string): Observable<TwoFactorLogin> {
    return this.http.post<TwoFactorLogin>(`${this.api}/auth/login/2fa`, { challengeToken, code });
  }

  status(): Observable<TwoFactorStatus> {
    return this.http.get<TwoFactorStatus>(`${this.api}/auth/2fa`, this.options);
  }

  startSetup(password: string): Observable<{ secret: string; otpauthUri: string }> {
    return this.http.post<{ secret: string; otpauthUri: string }>(`${this.api}/auth/2fa/setup`, { password }, this.options);
  }

  confirmSetup(code: string): Observable<{ recoveryCodes: string[]; token: string }> {
    return this.http.post<{ recoveryCodes: string[]; token: string }>(`${this.api}/auth/2fa/enable`, { code }, this.options);
  }

  renewRecoveryCodes(code: string): Observable<{ recoveryCodes: string[] }> {
    return this.http.post<{ recoveryCodes: string[] }>(`${this.api}/auth/2fa/recovery-codes`, { code }, this.options);
  }

  disable(proof: { code?: string; password?: string }): Observable<{ token: string }> {
    return this.http.post<{ token: string }>(`${this.api}/auth/2fa/disable`, proof, this.options);
  }

  resetForUser(userId: number, code: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.api}/users/${userId}/2fa/reset`, { code }, this.options);
  }
}

/** Meldung des Servers, sonst ein allgemeiner Text. */
export function serverMessage(error: any, fallback = 'Das hat nicht geklappt. Bitte später erneut versuchen.'): string {
  return typeof error?.error?.error === 'string' ? error.error.error : fallback;
}

/** Fehlertext für die Passwort-Anmeldung. */
export function loginErrorMessage(error: any): string {
  if (error?.status === 429 || error?.status >= 500) {
    return serverMessage(error, 'Anmeldung ist gerade nicht möglich. Bitte später erneut versuchen.');
  }
  return error?.status ? 'Ungültige E-Mail oder Passwort' : 'Keine Verbindung zum Server. Bitte erneut versuchen.';
}
