import { Component, inject } from '@angular/core';
import { FormsModule, FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../authentication.service';
import { GlobalService } from '../global.service';
import { TwoFactorLoginComponent } from '../two-factor/two-factor-login.component';
import { loginErrorMessage } from '../two-factor/two-factor.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, ReactiveFormsModule, RouterModule, TwoFactorLoginComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {


  loginForm: FormGroup;
  errorMessage: string | null = null;
  /** Gesetzt, wenn das Passwort stimmt und noch der Code aus der App fehlt. */
  challengeToken: string | null = null;
  passwordVisible: boolean = false;
  passwordImgOn = 'visibility_on.png';
  passwordImgOff = 'visibility_off.png';
  currentImage = this.passwordImgOff;

  constructor(private fb: FormBuilder, private router: Router, private authService: AuthService, private globalService: GlobalService) {
    this.loginForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });
  }

  onSubmit() {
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

  finishLogin(response: { token: string; role: string; usedRecoveryCode?: boolean }) {
    localStorage.setItem("token", response.token);
    
    // Benutzerrolle im GlobalService setzen (wird automatisch in localStorage gespeichert)
    this.globalService.setUserRole(response.role);
    this.globalService.setUserLoggedIn(true);
    
    // Favoriten beim Login laden
    this.globalService.onUserLogin();
    
    // selectedCustomer bei Login löschen
    this.globalService.clearSelectedCustomer();
    
    if (response.role == 'admin' && response.usedRecoveryCode) {
      this.router.navigate(['/zwei-faktor'], { queryParams: { ersatzcode: 1 } });
    } else if (response.role == 'admin' || response.role == 'employee') {
      this.router.navigate(['/admin']);
    } else {
      this.router.navigate(['/products']); // Erfolgreich weiterleiten
    }
  }

  forgotPassword() {
    this.authService.forgotPassword(this.loginForm.value).subscribe({
      next: (response) => {
        alert(response.message)
      },
      error: (error) => {
        alert('Bitte "NUR" E-Mail Adresse eingeben und auf "Passwort vergessen" Klicken!')
      }
    });
  }

  togglePassword() {
    this.currentImage = this.currentImage === this.passwordImgOff ? this.passwordImgOn : this.passwordImgOff;
    this.passwordVisible = !this.passwordVisible;
  }
  }
