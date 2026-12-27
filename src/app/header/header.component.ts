import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { gsap } from 'gsap';
import { ToggleCartService } from '../toggle-cart.service';
import { Router, RouterModule } from '@angular/router';
import { GlobalService } from '../global.service';
import { FormsModule, FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from '../authentication.service';
import { MatDialog } from '@angular/material/dialog';
import { MyDialogComponent } from '../my-dialog/my-dialog.component';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { WarenkorbComponent } from '../warenkorb/warenkorb.component';
import { environment } from '../../environments/environment';
import { WebPushService } from '../pwa/web-push.service';
import { clearStoredRole, readStoredRole } from '../pwa/session-role';
import { MatIconModule } from '@angular/material/icon';
import { TwoFactorLoginComponent } from '../two-factor/two-factor-login.component';
import { loginErrorMessage } from '../two-factor/two-factor.service';
import { isStaffNavItemActive, StaffNavGroup, StaffNavItem, staffNavGroupsFor } from '../navigation/staff-nav';

@Component({
  selector: 'app-header',
  imports: [RouterModule, FormsModule, ReactiveFormsModule, CommonModule, WarenkorbComponent, MatIconModule, TwoFactorLoginComponent],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit, OnDestroy {
  showModal = false;
  showLoginModal = false;
  showSideModal = false;

  @ViewChild('menuPanel') private menuPanel?: ElementRef<HTMLElement>;
  @ViewChild('menuButton') private menuButton?: ElementRef<HTMLElement>;
  private menuTimeline?: gsap.core.Timeline;
  private navGroupsCache: { role: string; groups: StaffNavGroup[] } = { role: '', groups: [] };
  isLoginMode = true;
  errorMessage: string | null = null;
  /** Gesetzt, wenn das Passwort stimmt und noch der Code aus der App fehlt. */
  challengeToken: string | null = null;
  showDevBadge = false;
  devBadgeLabel = 'DEV';
  devBadgeTitle = 'DEV — lokales Backend';
  
  // Form properties
  loginForm: FormGroup;
  registerForm: FormGroup;
  passwordVisible: boolean = false;
  confirmPasswordVisible: boolean = false;
  passwordImgOn = 'visibility_on.png';
  passwordImgOff = 'visibility_off.png';
  currentImage = this.passwordImgOff;
  currentImageConfirm = this.passwordImgOff;
  isSubmitted = false;
  
  private hiddenRoutes: string[] = ['/login', '/registration', '/verify', '/impress', '/privacy'];

  constructor(
    private toggleService: ToggleCartService, 
    private router: Router, 
    public globalService: GlobalService,
    private fb: FormBuilder,
    private authService: AuthService,
    private dialog: MatDialog,
    private ngZone: NgZone,
    private http: HttpClient,
    private webPush: WebPushService
  ) {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });

    this.registerForm = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(3)]],
      company: [''],
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]],
    }, {validators: this.passwordMatchValidator });

    // Event Listener für Login-Modal von anderen Komponenten
    window.addEventListener('openLoginModal', () => {
      this.ngZone.run(() => this.openLoginModal());
    });
  }

  ngOnInit() {
    this.http.get<{
      env?: string;
      port?: string;
      dbName?: string;
      dbHost?: string;
      dbPort?: string;
    }>(`${environment.apiUrl}/api/health`).subscribe({
      next: (health) => {
        if (health?.env !== 'development') {
          this.showDevBadge = false;
          return;
        }
        const apiPort = health.port || '?';
        const host = health.dbHost || '?';
        const db = health.dbName || '?';
        const dbPort = health.dbPort ? `:${health.dbPort}` : '';
        this.devBadgeLabel = `DEV · API localhost:${apiPort} · ${db} @ ${host}${dbPort}`;
        this.devBadgeTitle = `Lokales Backend localhost:${apiPort} — DB ${db} auf ${host}${dbPort}`;
        this.showDevBadge = true;
      },
      error: () => {
        this.showDevBadge = false;
      }
    });
  }

  passwordMatchValidator(form: FormGroup) {
    return form.get('password')?.value === form.get('confirmPassword')?.value
      ? null
      : { mismatch: true };
  }

  // Login Modal Methods
  openLoginModal() {
    this.showLoginModal = true;
    document.body.style.overflowY = 'hidden';
  }

  closeLoginModal() {
    this.showLoginModal = false;
    this.isLoginMode = true;
    this.challengeToken = null;
    this.errorMessage = null;
    this.loginForm.reset();
    this.registerForm.reset();
    document.body.style.overflowY = 'auto';
  }

  toggleMode() {
    this.isLoginMode = !this.isLoginMode;
    this.errorMessage = null;
    this.loginForm.reset();
    this.registerForm.reset();
  }

  handleLogin() {
    if (this.loginForm.valid) {
      this.authService.login(this.loginForm.value).subscribe({
        next: (response) => {
          this.errorMessage = null;
          if (response.twoFactorRequired) {
            this.challengeToken = response.challengeToken;
            return;
          }
          this.finishLogin(response);
        },
        error: (error) => {
          console.error('Login fehlgeschlagen:', error);
          this.errorMessage = loginErrorMessage(error);
        }
      });
    }
  }

  /** Zurück zum Passwort-Schritt, z. B. wenn die Anmeldung abgelaufen ist. */
  cancelTwoFactor(message: string | null) {
    this.challengeToken = null;
    this.errorMessage = message;
    this.loginForm.get('password')?.reset('');
  }

  finishLogin(response: { token: string; role: string; name?: string; email?: string; usedRecoveryCode?: boolean }) {
    localStorage.setItem("token", response.token);
    
    // Benutzerrolle und Name im GlobalService setzen
    this.globalService.setUserRole(response.role);
    this.globalService.setUserName(response.name || response.email || 'Benutzer');
    this.globalService.setUserLoggedIn(true);
    
    // selectedCustomer bei Login löschen
    this.globalService.clearSelectedCustomer();
    
    // Modal schließen und Seite neu laden
    this.closeLoginModal();
    if (response.role === 'admin' && response.usedRecoveryCode) {
      window.location.assign('/zwei-faktor?ersatzcode=1');
    } else {
      window.location.reload();
    }
  }

  handleRegistration() {
    this.isSubmitted = true;
    if (this.registerForm.valid) {
      this.authService.register(this.registerForm.value).subscribe({
        next: (response) => {
          this.showEmailCheckDialog();
          this.toggleMode(); // Zurück zum Login-Modus
        },
        error: () => {
          this.showErrorDialog();
        }
      });
    } else {
      this.errorMessage = 'Bitte alle Felder korrekt ausfüllen!';
    }
  }

  forgotPassword() {
    if (this.loginForm.get('email')?.valid) {
      this.authService.forgotPassword(this.loginForm.value).subscribe({
        next: (response) => {
          alert(response.message)
        },
        error: (error) => {
          alert('Bitte "NUR" E-Mail Adresse eingeben und auf "Passwort vergessen" Klicken!')
        }
      });
    } else {
      alert('Bitte geben Sie zuerst eine gültige E-Mail-Adresse ein!')
    }
  }

  togglePassword() {
    this.currentImage = this.currentImage === this.passwordImgOff ? this.passwordImgOn : this.passwordImgOff;
    this.passwordVisible = !this.passwordVisible;
  }

  toggleConfirmPassword() {
    this.currentImageConfirm = this.currentImageConfirm === this.passwordImgOff ? this.passwordImgOn : this.passwordImgOff;
    this.confirmPasswordVisible = !this.confirmPasswordVisible;
  }

  showEmailCheckDialog(): void {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Konto bestätigen',
        message: 'Wir haben dir eine E-Mail mit einem Bestätigungslink geschickt. Bitte prüfe dein Postfach, um dein Konto zu verifizieren.',
        buttonLabel: 'Verstanden'
      },
      maxWidth: '400px',
      minWidth: '300px',
    });
  }

  showErrorDialog() {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Fehler!',
        message: 'Registrierung fehlgeschlagen. Bitte versuche es erneut.',
        buttonLabel: 'Verstanden'
      },
      maxWidth: '400px',
      minWidth: '300px',
    });
  }

  // Existing methods
  toggleWarenkorb(event?: MouseEvent) {
    // Menü und Warenkorb nie gleichzeitig offen
    if (this.showSideModal) this.closeSideModal();
    this.toggleService.toggle(event?.currentTarget as HTMLElement | undefined);
  }

  get cartOpen(): boolean {
    return this.toggleService.visible;
  }

  openModal() {
    this.showModal = true;
  }

  logOut() {
    void this.webPush.disable();
    localStorage.removeItem('token');
    clearStoredRole();
    localStorage.removeItem('warenkorb');
    this.globalService.clearSelectedCustomer();
    this.globalService.setUserLoggedIn(false);
    this.globalService.setUserRole('');
    
    // Favoriten beim Logout leeren
    this.globalService.onUserLogout();
    
    this.showModal = false;
    this.router.navigate(['/products']);
  }

  goBack() {
    this.showModal = false;
  }

  shouldHideElement(): boolean {
    return this.hiddenRoutes.includes(this.router.url);
  }

  shouldHideElementAdmin(): boolean {
    return (
      this.router.url === '/admin' ||
      this.router.url.startsWith('/mitarbeiterplanung') ||
      this.router.url.startsWith('/picking')
    );
  }

  navigateToAdmin() {
    this.globalService.clearSelectedCustomer();
    this.router.navigate(['/admin']);
  }

  // Menü-Popover
  get userInitials(): string {
    const name = (this.globalService.getUserName() || '').trim();
    if (!name) return '?';
    const parts = name.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
    return (first + last).toUpperCase();
  }

  toggleSideModal(event?: MouseEvent) {
    if (this.showSideModal) {
      this.closeSideModal();
    } else {
      // detail === 0: per Tastatur (Enter/Leertaste) ausgelöst
      this.openSideModal(event?.detail === 0);
    }
  }

  openSideModal(viaKeyboard = false) {
    if (this.showSideModal) return;
    this.toggleService.close(); // Menü und Warenkorb nie gleichzeitig offen
    this.showSideModal = true;
    this.ngZone.runOutsideAngular(() => this.playMenuOpen(viaKeyboard));
  }

  /** Bereiche im Menü je nach Rolle (Admin/Mitarbeiter); Kunden sehen keine. */
  get navGroups(): StaffNavGroup[] {
    const role = this.globalService.getUserRole() || readStoredRole() || '';
    if (this.navGroupsCache.role !== role) {
      this.navGroupsCache = { role, groups: staffNavGroupsFor(role) };
    }
    return this.navGroupsCache.groups;
  }

  isNavItemActive(item: StaffNavItem): boolean {
    return isStaffNavItemActive(item, this.router.url);
  }

  /** Bereich öffnen: erst Menü schließen, dann navigieren, damit sich der Inhalt
   *  nicht während der Animation ändert. Cmd/Strg/Mittelklick → neuer Tab wie gewohnt. */
  onNavItemClick(event: MouseEvent, route: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.closeSideModal(false, () => {
      if (route === '/admin') this.globalService.clearSelectedCustomer();
      void this.router.navigateByUrl(route);
    });
  }

  /** Abmelden: erst Menü schließen, dann die Rückfrage öffnen. */
  onMenuAction(action: 'logout') {
    this.closeSideModal(false, () => {
      if (action === 'logout') this.openModal();
    });
  }

  closeSideModal(restoreFocus = false, afterClose?: () => void) {
    if (!this.showSideModal) return;
    const panel = this.menuPanel?.nativeElement;
    const button = this.menuButton?.nativeElement;
    // während des Schließens keine Hover-Zustände mehr
    if (panel) panel.style.pointerEvents = 'none';
    const finish = () => {
      if (panel) gsap.set(panel, { visibility: 'hidden' });
      this.ngZone.run(() => {
        this.showSideModal = false;
        afterClose?.();
      });
      if (restoreFocus) button?.focus();
    };
    if (!panel || !button) {
      finish();
      return;
    }

    this.menuTimeline?.kill();
    const lines = button.querySelectorAll<HTMLElement>('.hamburger-icon span');

    // Eigene, kurze Schließ-Animation statt reverse(): reagiert sofort
    this.ngZone.runOutsideAngular(() => {
      this.menuTimeline = gsap
        .timeline({ onComplete: finish })
        .to(panel, { scale: 0.92, y: -4, autoAlpha: 0, duration: 0.18, ease: 'power2.out', force3D: true }, 0)
        .to(lines, { y: 0, rotate: 0, scaleX: 1, autoAlpha: 1, duration: 0.22, ease: 'power2.out' }, 0);
    });
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.showSideModal) this.closeSideModal(true);
  }

  @HostListener('window:resize')
  onResize() {
    if (this.showSideModal) this.closeSideModal();
  }

  /**
   * Das Popover zoomt aus dem Menü-Button heraus auf (Ursprung = Button-Mitte),
   * die Einträge blenden kurz gestaffelt ein, und das ☰ wird gleichzeitig zum ✕.
   * Animiert werden nur transform und opacity, damit alles auf der GPU läuft
   * und der Glas-Blur nicht pro Frame neu gezeichnet werden muss.
   */
  private playMenuOpen(focusFirstItem = false) {
    const panel = this.menuPanel?.nativeElement;
    const button = this.menuButton?.nativeElement;
    if (!panel || !button) return;

    this.menuTimeline?.kill();

    const btn = button.getBoundingClientRect();
    const bar = button.closest('header')?.getBoundingClientRect();
    const gap = 8;
    const top = Math.round((bar?.bottom ?? btn.bottom) + gap);
    const right = Math.max(8, Math.round(window.innerWidth - btn.right - 2));

    // rechte Kante des Popovers an der rechten Kante des Buttons ausrichten
    panel.style.pointerEvents = '';
    panel.style.top = `${top}px`;
    panel.style.right = `${right}px`;
    panel.style.maxHeight = `${Math.max(240, window.innerHeight - top - 12)}px`;

    // Transform-Ursprung = Mitte des Buttons, relativ zum Popover
    const panelWidth = panel.offsetWidth;
    const originX = panelWidth - (window.innerWidth - right - (btn.left + btn.width / 2));
    const originY = btn.top + btn.height / 2 - top;

    const items = panel.querySelectorAll<HTMLElement>('.menu-reveal');
    const lines = button.querySelectorAll<HTMLElement>('.hamburger-icon span');
    const lineShift = 5.125; // (12px Icon-Höhe - 1.75px Linie) / 2
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tl = gsap.timeline({
      onComplete: () => {
        // nur bei Tastaturbedienung in das Menü springen, sonst wirkt der erste Eintrag „ausgewählt“
        if (this.showSideModal && focusFirstItem) panel.querySelector<HTMLElement>('.menu-item')?.focus({ preventScroll: true });
      },
    });

    if (reduceMotion) {
      tl.set(items, { autoAlpha: 1, y: 0 })
        .fromTo(panel, { autoAlpha: 0, scale: 1, y: 0 }, { autoAlpha: 1, duration: 0.15, ease: 'none' }, 0)
        .set(lines[0], { y: lineShift, rotate: 45 }, 0)
        .set(lines[1], { autoAlpha: 0 }, 0)
        .set(lines[2], { y: -lineShift, rotate: -45 }, 0);
    } else {
      tl.fromTo(
          panel,
          { transformOrigin: `${originX}px ${originY}px`, scale: 0.55, y: -4, autoAlpha: 0 },
          { scale: 1, y: 0, autoAlpha: 1, duration: 0.38, ease: 'expo.out', force3D: true },
          0
        )
        .fromTo(
          items,
          { autoAlpha: 0, y: -4 },
          { autoAlpha: 1, y: 0, duration: 0.26, stagger: { amount: 0.16 }, ease: 'power2.out', force3D: true },
          0.06
        )
        .to(lines[0], { y: lineShift, rotate: 45, duration: 0.32, ease: 'back.out(1.8)' }, 0)
        .to(lines[1], { scaleX: 0, autoAlpha: 0, duration: 0.16, ease: 'power2.out' }, 0)
        .to(lines[2], { y: -lineShift, rotate: -45, duration: 0.32, ease: 'back.out(1.8)' }, 0);
    }

    this.menuTimeline = tl;
  }

  ngOnDestroy() {
    this.menuTimeline?.kill();
  }

  navigateToHome() {
    this.router.navigate(['/products']);
  }
}
