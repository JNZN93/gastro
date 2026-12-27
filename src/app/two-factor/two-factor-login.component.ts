import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TwoFactorCodeFormComponent } from './code-form.component';
import { serverMessage, TwoFactorLogin, TwoFactorService } from './two-factor.service';

/** Zweiter Schritt der Anmeldung, nachdem das Passwort gestimmt hat. */
@Component({
  selector: 'app-two-factor-login',
  imports: [TwoFactorCodeFormComponent],
  template: `
    <app-two-factor-code-form
      [allowRecovery]="true"
      submitLabel="Anmelden"
      cancelLabel="Zurück zur Anmeldung"
      [busy]="busy"
      [error]="error"
      (codeSubmitted)="submit($event)"
      (cancelled)="cancelled.emit(null)" />
  `,
})
export class TwoFactorLoginComponent {
  @Input({ required: true }) challengeToken!: string;
  @Output() completed = new EventEmitter<TwoFactorLogin>();
  /** Zurück zum Passwort, bei abgelaufener Anmeldung mit Hinweis. */
  @Output() cancelled = new EventEmitter<string | null>();

  busy = false;
  error: string | null = null;

  constructor(private twoFactor: TwoFactorService) {}

  submit(code: string): void {
    this.busy = true;
    this.error = null;
    this.twoFactor.completeLogin(this.challengeToken, code).subscribe({
      next: (login) => this.completed.emit(login),
      error: (error) => {
        this.busy = false;
        if (error?.status === 401) this.cancelled.emit(serverMessage(error));
        else this.error = serverMessage(error);
      },
    });
  }
}
