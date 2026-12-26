import { DatePipe } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import * as QRCode from 'qrcode';
import { TwoFactorCodeFormComponent } from './code-form.component';
import { serverMessage, TwoFactorService, TwoFactorStatus } from './two-factor.service';

type Step = 'overview' | 'password' | 'scan' | 'codes' | 'renew' | 'new-phone' | 'disable';

/** Eigene Zwei-Faktor-Anmeldung einrichten und verwalten. */
@Component({
  selector: 'app-two-factor-settings',
  imports: [FormsModule, DatePipe, MatIconModule, TwoFactorCodeFormComponent],
  templateUrl: './two-factor-settings.component.html',
  styleUrl: './two-factor-settings.component.scss',
})
export class TwoFactorSettingsComponent implements OnInit {
  status: TwoFactorStatus | null = null;
  loadError: string | null = null;
  step: Step = 'overview';
  busy = false;
  error: string | null = null;
  notice: string | null = null;

  password = '';
  qrImage = '';
  secret = '';
  otpauthUri = '';
  recoveryCodes: string[] = [];
  codesSaved = false;
  copied = false;

  constructor(
    private twoFactor: TwoFactorService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.has('ersatzcode')) {
      this.notice = 'Sie haben sich mit einem Ersatzcode angemeldet. Er gilt jetzt nicht mehr. Ist Ihr Handy weg, richten Sie hier gleich ein neues ein.';
    }
    this.load();
  }

  load(): void {
    this.loadError = null;
    this.twoFactor.status().subscribe({
      next: (status) => (this.status = status),
      error: (error) => (this.loadError = serverMessage(error, 'Die Einstellungen konnten nicht geladen werden.')),
    });
  }

  /** Schlüssel in Vierergruppen, zum Abtippen ohne Kamera. */
  get readableSecret(): string {
    return this.secret.match(/.{1,4}/g)?.join(' ') ?? '';
  }

  go(step: Step): void {
    this.step = step;
    this.error = null;
    this.password = '';
    if (step !== 'overview') this.notice = null;
    window.scrollTo({ top: 0 });
  }

  startSetup(): void {
    this.run(this.twoFactor.startSetup(this.password), async ({ secret, otpauthUri }) => {
      this.qrImage = await QRCode.toDataURL(otpauthUri, { width: 440, margin: 4 });
      this.secret = secret;
      this.otpauthUri = otpauthUri;
      this.go('scan');
    });
  }

  confirmSetup(code: string): void {
    this.run(this.twoFactor.confirmSetup(code), ({ recoveryCodes, token }) => {
      // Ab jetzt gilt nur noch die Sitzung, die mit Code bestätigt ist.
      localStorage.setItem('token', token);
      this.qrImage = this.secret = this.otpauthUri = '';
      this.showCodes(recoveryCodes);
    });
  }

  renewCodes(code: string): void {
    this.run(this.twoFactor.renewRecoveryCodes(code), ({ recoveryCodes }) => this.showCodes(recoveryCodes));
  }

  /** Schaltet die 2FA aus. Bei einem neuen Handy geht es direkt mit der Einrichtung weiter. */
  disable(proof: { code?: string; password?: string }): void {
    const newPhone = this.step === 'new-phone';
    this.run(this.twoFactor.disable(proof), ({ token }) => {
      localStorage.setItem('token', token);
      if (this.status) this.status = { ...this.status, enabled: false, enabledAt: null, recoveryCodesLeft: 0 };
      this.go(newPhone ? 'password' : 'overview');
      this.notice = newPhone
        ? 'Das alte Handy ist entfernt. Richten Sie jetzt das neue ein.'
        : 'Die Zwei-Faktor-Anmeldung ist ausgeschaltet. Andere Geräte wurden abgemeldet.';
    });
  }

  finish(): void {
    this.recoveryCodes = [];
    this.go('overview');
    this.notice = 'Fertig. Bei der nächsten Anmeldung fragen wir nach dem Code aus der App.';
    this.load();
  }

  async copyCodes(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.recoveryCodes.join('\n'));
      this.copied = true;
    } catch {
      this.error = 'Kopieren ist hier nicht möglich. Bitte die Codes abschreiben oder drucken.';
    }
  }

  printCodes(): void {
    const page = window.open('', '_blank', 'width=480,height=640');
    if (!page) {
      this.error = 'Das Druckfenster wurde blockiert. Bitte die Codes kopieren oder abschreiben.';
      return;
    }
    const title = page.document.createElement('h2');
    title.textContent = 'Ersatzcodes Gastro Depot Worms';
    const hint = page.document.createElement('p');
    hint.textContent = 'Jeder Code gilt einmal. Sicher aufbewahren, nicht zusammen mit dem Passwort.';
    const list = page.document.createElement('pre');
    list.style.fontSize = '18px';
    list.textContent = this.recoveryCodes.join('\n');
    page.document.body.append(title, hint, list);
    page.print();
  }

  goBack(): void {
    void this.router.navigate(['/admin']);
  }

  private showCodes(codes: string[]): void {
    this.go('codes');
    this.recoveryCodes = codes;
    this.codesSaved = this.copied = false;
  }

  private run<T>(request: Observable<T>, done: (result: T) => void | Promise<void>): void {
    this.busy = true;
    this.error = null;
    request.subscribe({
      next: async (result) => {
        await done(result);
        this.busy = false;
      },
      error: (error) => {
        this.busy = false;
        this.error = serverMessage(error);
      },
    });
  }
}
