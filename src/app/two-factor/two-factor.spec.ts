import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TwoFactorLoginComponent } from './two-factor-login.component';
import { loginErrorMessage } from './two-factor.service';

describe('Zwei-Faktor-Anmeldung', () => {
  let fixture: ComponentFixture<TwoFactorLoginComponent>;
  let http: HttpTestingController;

  const element = () => fixture.nativeElement as HTMLElement;
  const enter = async (value: string) => {
    const field = element().querySelector('input')!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const submit = () => element().querySelector('form')!.dispatchEvent(new Event('submit'));

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule, TwoFactorLoginComponent] });
    fixture = TestBed.createComponent(TwoFactorLoginComponent);
    fixture.componentRef.setInput('challengeToken', 'zwischenschritt');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('schickt nur vollständige Codes ab', async () => {
    await enter('12345');
    submit();
    http.expectNone('/api/auth/login/2fa');

    const done = jasmine.createSpy();
    fixture.componentInstance.completed.subscribe(done);
    await enter('123 456');
    submit();
    const request = http.expectOne('/api/auth/login/2fa');
    expect(request.request.body).toEqual({ challengeToken: 'zwischenschritt', code: '123 456' });
    const login = { token: 't', role: 'admin', usedRecoveryCode: false };
    request.flush(login);
    expect(done).toHaveBeenCalledOnceWith(login);
  });

  it('zeigt bei einem falschen Code die Meldung und bleibt im Schritt', async () => {
    const cancelled = jasmine.createSpy();
    fixture.componentInstance.cancelled.subscribe(cancelled);
    await enter('111111');
    submit();
    http.expectOne('/api/auth/login/2fa').flush({ error: 'Code falsch' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(element().querySelector('[role=alert]')?.textContent).toBe('Code falsch');
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('geht bei abgelaufener Anmeldung zurück zum Passwort', async () => {
    const cancelled = jasmine.createSpy();
    fixture.componentInstance.cancelled.subscribe(cancelled);
    await enter('111111');
    submit();
    http.expectOne('/api/auth/login/2fa').flush({ error: 'Abgelaufen' }, { status: 401, statusText: 'Unauthorized' });
    expect(cancelled).toHaveBeenCalledOnceWith('Abgelaufen');
  });

  it('nimmt Ersatzcodes erst nach dem Umschalten an', async () => {
    await enter('ABCD-2345');
    submit();
    http.expectNone('/api/auth/login/2fa');
    (element().querySelector('.code-links button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await enter('ABCD-2345');
    submit();
    http.expectOne('/api/auth/login/2fa').flush({ token: 't', role: 'admin', usedRecoveryCode: true });
  });

  it('unterscheidet falsches Passwort, Sperre und fehlende Verbindung', () => {
    expect(loginErrorMessage({ status: 400, error: { error: 'x' } })).toBe('Ungültige E-Mail oder Passwort');
    expect(loginErrorMessage({ status: 429, error: { error: 'Zu viele Versuche.' } })).toBe('Zu viele Versuche.');
    expect(loginErrorMessage({ status: 0 })).toContain('Keine Verbindung');
  });
});
