import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../authentication.service';
import { UserService, User, UserFormData } from '../user.service';
import { environment } from '../../environments/environment';
import { TwoFactorCodeFormComponent } from '../two-factor/code-form.component';
import { serverMessage, TwoFactorService } from '../two-factor/two-factor.service';

interface CustomerRecord {
  id: number;
  customer_number: string;
  last_name_company?: string;
  name_addition?: string;
  street?: string;
  postal_code?: string;
  city?: string;
  email?: string;
}

@Component({
  selector: 'app-user-management',
  imports: [CommonModule, FormsModule, RouterLink, TwoFactorCodeFormComponent],
  templateUrl: './user-management.component.html',
  styleUrl: './user-management.component.scss',
})
export class UserManagementComponent implements OnInit {
  users: User[] = [];
  searchTerm: string = '';
  roleFilter: string = '';
  showEditModal: boolean = false;
  editingUser: User | null = null;
  isSaving: boolean = false;
  
  // Message handling
  showMessage: boolean = false;
  messageType: 'success' | 'error' = 'success';
  messageTitle: string = '';
  messageText: string = '';

  // Modal states
  showResetPasswordModal: boolean = false;
  isResettingPassword: boolean = false;
  userToResetPassword: User | null = null;
  
  // Delete modal states
  showDeleteUserModal: boolean = false;
  isDeletingUser: boolean = false;
  userToDelete: User | null = null;
  confirmDeleteEmail: string = '';

  // Zwei-Faktor-Anmeldung eines anderen Admins zurücksetzen
  userToResetTwoFactor: User | null = null;
  isResettingTwoFactor = false;
  twoFactorError: string | null = null;
  private currentUserId: number | null = null;
  /** Diese Sitzung wurde selbst mit einem Code bestätigt. */
  currentUserHasTwoFactor = false;

  // Form data
  userFormData: UserFormData = {
    name: '',
    email: '',
    company: '',
    customer_number: '',
    role: 'user'
  };

  customers: CustomerRecord[] = [];
  filteredCustomers: CustomerRecord[] = [];
  customerSearchTerm = '';
  selectedCustomerIndex = -1;
  customerDropdownOpen = false;
  isLoadingCustomers = false;
  customersLoadError = '';
  private suggestAllCustomers = false;
  private ignoreNextCustomerBlur = false;
  private readonly customerSuggestionLimit = 40;

  @ViewChild('customerSearchInput') customerSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('customerDropdown') customerDropdown?: ElementRef<HTMLElement>;

  constructor(
    private router: Router,
    private userService: UserService,
    private authService: AuthService,
    private twoFactor: TwoFactorService
  ) { }

  ngOnInit(): void {
    this.checkUserRole();
    this.loadUsers();
  }

  // Getter für gefilterte User
  get filteredUsers() {
    let filtered = this.users;

    // Filter nach Suchbegriff
    if (this.searchTerm) {
      filtered = filtered.filter(user => 
        user.name?.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        user.email?.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        user.company?.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        user.customer_number?.toLowerCase().includes(this.searchTerm.toLowerCase())
      );
    }

    // Filter nach Rolle
    if (this.roleFilter) {
      filtered = filtered.filter(user => user.role === this.roleFilter);
    }

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.created_at).getTime();
      const bTime = new Date(b.created_at).getTime();
      const aValid = Number.isNaN(aTime) ? 0 : aTime;
      const bValid = Number.isNaN(bTime) ? 0 : bTime;
      if (bValid !== aValid) {
        return bValid - aValid;
      }
      return b.id - a.id;
    });
  }

  checkUserRole() {
    this.authService.checkToken(localStorage.getItem('token')).subscribe({
      next: (response) => {
        if (response?.user?.role !== 'admin') {
          this.router.navigate(['/login']);
        }
        this.currentUserId = response?.user?.id ?? null;
        this.currentUserHasTwoFactor = response?.user?.mfa === true;
      },
      error: (error) => {
        console.error(error);
        this.router.navigate(['/login']);
      }
    });
  }

  loadUsers() {
    this.userService.getAllUsers().subscribe({
      next: (users: User[]) => {
        this.users = users;
      },
      error: (error: any) => {
        console.error('Fehler beim Laden der User:', error);
        this.showErrorMessage('Fehler', 'Fehler beim Laden der Benutzer. Bitte versuchen Sie es später erneut.');
      }
    });
  }

  // Statistik-Methoden
  getUsersByRole(role: string) {
    return this.users.filter(user => user.role === role);
  }

  getActiveUsers() {
    // User sind als "aktiv" betrachtet, wenn sie in den letzten 30 Tagen erstellt wurden
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    return this.users.filter(user => {
      const createdAt = new Date(user.created_at);
      return createdAt >= thirtyDaysAgo;
    });
  }

  getRoleDisplayName(role: string): string {
    switch (role) {
      case 'admin':
        return 'Administrator';
      case 'employee':
        return 'Mitarbeiter';
      case 'user':
        return 'Kunde';
      default:
        return role;
    }
  }



  openEditUserModal(user: User) {
    this.editingUser = user;
    this.userFormData = {
      name: user.name,
      email: user.email,
      company: user.company || '',
      customer_number: user.customer_number || '',
      role: user.role
    };
    this.customerSearchTerm = user.customer_number || '';
    this.customerDropdownOpen = false;
    this.suggestAllCustomers = false;
    this.selectedCustomerIndex = -1;
    this.showEditModal = true;
    this.ensureCustomersLoaded();
  }

  closeEditModal() {
    this.showEditModal = false;
    this.editingUser = null;
    this.customerDropdownOpen = false;
    this.customerSearchTerm = '';
    this.userFormData = {
      name: '',
      email: '',
      company: '',
      customer_number: '',
      role: 'user'
    };
  }

  // User speichern/aktualisieren
  saveUser() {
    if (!this.editingUser) {
      this.showErrorMessage('Fehler', 'Kein Benutzer zum Bearbeiten ausgewählt.');
      return;
    }

    if (!this.userFormData.name || !this.userFormData.email || !this.userFormData.role) {
      this.showErrorMessage('Validierungsfehler', 'Bitte füllen Sie alle Pflichtfelder aus.');
      return;
    }

    this.isSaving = true;

    const requestBody: UserFormData = {
      role: this.userFormData.role,
      email: this.userFormData.email,
      customer_number: this.userFormData.customer_number,
      company: this.userFormData.company,
      name: this.userFormData.name
    };

    // User aktualisieren
    this.userService.updateUser(this.editingUser.id, requestBody).subscribe({
      next: () => {
        this.showSuccessMessage('Erfolg', 'Benutzer wurde erfolgreich aktualisiert.');
        this.loadUsers();
        this.closeEditModal();
      },
      error: (error: any) => {
        console.error('Fehler beim Aktualisieren des Users:', error);
        this.showErrorMessage('Fehler', 'Fehler beim Aktualisieren des Benutzers. Bitte versuchen Sie es später erneut.');
      },
      complete: () => {
        this.isSaving = false;
      }
    });
  }

  // Message-Handling
  showSuccessMessage(title: string, text: string) {
    this.messageType = 'success';
    this.messageTitle = title;
    this.messageText = text;
    this.showMessage = true;
  }

  showErrorMessage(title: string, text: string) {
    this.messageType = 'error';
    this.messageTitle = title;
    this.messageText = text;
    this.showMessage = true;
  }

  closeMessage() {
    this.showMessage = false;
  }

  // Reset Password Methods
  openResetPasswordModal(user: User) {
    this.userToResetPassword = user;
    this.showResetPasswordModal = true;
  }

  closeResetPasswordModal() {
    this.showResetPasswordModal = false;
    this.userToResetPassword = null;
  }

  confirmResetPassword() {
    if (!this.userToResetPassword) {
      this.showErrorMessage('Fehler', 'Kein Benutzer ausgewählt.');
      return;
    }

    this.isResettingPassword = true;

    this.userService.resetPassword(this.userToResetPassword.email).subscribe({
      next: () => {
        this.showSuccessMessage('Erfolg', 'Passwort-Reset-E-Mail wurde erfolgreich an ' + this.userToResetPassword?.email + ' gesendet.');
        this.closeResetPasswordModal();
      },
      error: (error: any) => {
        console.error('Fehler beim Senden der Passwort-Reset-E-Mail:', error);
        this.showErrorMessage('Fehler', 'Fehler beim Senden der Passwort-Reset-E-Mail. Bitte versuchen Sie es später erneut.');
      },
      complete: () => {
        this.isResettingPassword = false;
      }
    });
  }

  // Zwei-Faktor-Anmeldung
  canResetTwoFactor(user: User): boolean {
    return !!user.two_factor_enabled && user.id !== this.currentUserId;
  }

  openResetTwoFactorModal(user: User) {
    this.userToResetTwoFactor = user;
    this.twoFactorError = null;
  }

  closeResetTwoFactorModal() {
    this.userToResetTwoFactor = null;
    this.isResettingTwoFactor = false;
  }

  confirmResetTwoFactor(code: string) {
    const user = this.userToResetTwoFactor;
    if (!user) return;
    this.isResettingTwoFactor = true;
    this.twoFactorError = null;
    this.twoFactor.resetForUser(user.id, code).subscribe({
      next: () => {
        this.closeResetTwoFactorModal();
        this.loadUsers();
        this.showSuccessMessage('Zurückgesetzt', `${user.name || user.email} kann sich wieder mit dem Passwort anmelden und sollte die Zwei-Faktor-Anmeldung gleich neu einrichten.`);
      },
      error: (error: any) => {
        this.isResettingTwoFactor = false;
        this.twoFactorError = serverMessage(error);
      }
    });
  }

  // Delete User Methods
  openDeleteUserModal(user: User) {
    this.userToDelete = user;
    this.confirmDeleteEmail = '';
    this.showDeleteUserModal = true;
  }

  closeDeleteUserModal() {
    this.showDeleteUserModal = false;
    this.userToDelete = null;
    this.confirmDeleteEmail = '';
  }

  confirmDeleteUser() {
    if (!this.userToDelete) {
      this.showErrorMessage('Fehler', 'Kein Benutzer ausgewählt.');
      return;
    }

    if (this.confirmDeleteEmail !== this.userToDelete.email) {
      this.showErrorMessage('Validierungsfehler', 'E-Mail-Adresse stimmt nicht überein.');
      return;
    }

    this.isDeletingUser = true;

    this.userService.deleteUser(this.userToDelete.id).subscribe({
      next: () => {
        this.showSuccessMessage('Erfolg', 'Benutzer wurde erfolgreich gelöscht.');
        this.loadUsers();
        this.closeDeleteUserModal();
      },
      error: (error: any) => {
        console.error('Fehler beim Löschen des Users:', error);
        this.showErrorMessage('Fehler', 'Fehler beim Löschen des Benutzers. Bitte versuchen Sie es später erneut.');
      },
      complete: () => {
        this.isDeletingUser = false;
      }
    });
  }

  get linkedCustomer(): CustomerRecord | null {
    const number = (this.userFormData.customer_number || '').trim();
    if (!number) {
      return null;
    }
    return this.customers.find((customer) => String(customer.customer_number) === number) ?? null;
  }

  get visibleCustomers(): CustomerRecord[] {
    return this.filteredCustomers.slice(0, this.customerSuggestionLimit);
  }

  get hasMoreCustomerSuggestions(): boolean {
    return this.filteredCustomers.length > this.visibleCustomers.length;
  }

  onCustomerFieldFocus(): void {
    this.customerDropdownOpen = true;
    this.suggestAllCustomers = true;
    this.selectedCustomerIndex = -1;
    this.filteredCustomers = this.customers;
    this.ensureCustomersLoaded();
    setTimeout(() => this.customerSearchInput?.nativeElement?.select(), 0);
  }

  onCustomerFieldInput(): void {
    this.suggestAllCustomers = false;
    this.customerDropdownOpen = true;
    this.filterCustomers();
  }

  onCustomerFieldBlur(): void {
    setTimeout(() => {
      if (this.ignoreNextCustomerBlur) {
        this.ignoreNextCustomerBlur = false;
        return;
      }
      this.commitCustomerQuery();
    }, 200);
  }

  onCustomerOptionMouseDown(event: MouseEvent, customer: CustomerRecord): void {
    event.preventDefault();
    this.ignoreNextCustomerBlur = true;
    this.selectCustomer(customer);
  }

  clearCustomerNumber(): void {
    this.userFormData.customer_number = '';
    this.customerSearchTerm = '';
    this.customerDropdownOpen = false;
    this.suggestAllCustomers = false;
  }

  selectCustomer(customer: CustomerRecord): void {
    this.userFormData.customer_number = customer.customer_number || '';
    this.customerSearchTerm = customer.customer_number || '';
    this.customerDropdownOpen = false;
    this.suggestAllCustomers = false;
    this.selectedCustomerIndex = -1;
  }

  filterCustomers(): void {
    this.selectedCustomerIndex = -1;
    const term = this.suggestAllCustomers ? '' : this.customerSearchTerm.trim();
    if (!term) {
      this.filteredCustomers = this.customers;
      return;
    }
    this.filteredCustomers = this.customers.filter((customer) => this.customerMatchesSearch(customer, term));
  }

  onCustomerSearchKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.customerDropdownOpen = false;
      this.customerSearchTerm = this.userFormData.customer_number || '';
      return;
    }

    if (!this.customerDropdownOpen) {
      return;
    }

    const suggestions = this.visibleCustomers;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (suggestions.length === 0) {
        return;
      }
      this.selectedCustomerIndex = this.selectedCustomerIndex < 0
        ? 0
        : Math.min(this.selectedCustomerIndex + 1, suggestions.length - 1);
      this.scrollHighlightedCustomerIntoView();
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (suggestions.length === 0) {
        return;
      }
      this.selectedCustomerIndex = this.selectedCustomerIndex <= 0 ? 0 : this.selectedCustomerIndex - 1;
      this.scrollHighlightedCustomerIntoView();
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const index = this.selectedCustomerIndex >= 0 ? this.selectedCustomerIndex : 0;
      if (suggestions[index]) {
        this.selectCustomer(suggestions[index]);
      }
    }
  }

  private ensureCustomersLoaded(): void {
    if (this.customers.length > 0 || this.isLoadingCustomers) {
      return;
    }
    this.loadCustomers();
  }

  private loadCustomers(): void {
    this.isLoadingCustomers = true;
    this.customersLoadError = '';
    const token = localStorage.getItem('token');

    fetch(`${environment.apiUrl}/api/customers`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error('Fehler beim Laden der Kunden');
        }
        return response.json();
      })
      .then((data: CustomerRecord[]) => {
        this.customers = Array.isArray(data) ? data : [];
        this.filterCustomers();
        this.isLoadingCustomers = false;
      })
      .catch((error) => {
        console.error('Fehler beim Laden der Kunden:', error);
        this.customersLoadError = 'Kunden konnten nicht geladen werden.';
        this.isLoadingCustomers = false;
      });
  }

  private commitCustomerQuery(): void {
    if (!this.customerDropdownOpen && this.customerSearchTerm === (this.userFormData.customer_number || '')) {
      return;
    }

    this.customerDropdownOpen = false;
    this.suggestAllCustomers = false;
    this.selectedCustomerIndex = -1;

    const typed = this.customerSearchTerm.trim();
    const current = (this.userFormData.customer_number || '').trim();
    if (!typed) {
      this.userFormData.customer_number = '';
      this.customerSearchTerm = '';
      return;
    }

    const exact = this.customers.find((customer) => String(customer.customer_number) === typed);
    if (exact) {
      this.userFormData.customer_number = exact.customer_number;
      this.customerSearchTerm = exact.customer_number;
      return;
    }

    this.customerSearchTerm = current;
  }

  private scrollHighlightedCustomerIntoView(): void {
    setTimeout(() => {
      const option = this.customerDropdown?.nativeElement?.querySelector('.customer-option.selected') as HTMLElement | null;
      option?.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  private normalizeCustomerSearchTerm(term: string): string {
    return term
      .toLowerCase()
      .trim()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss');
  }

  private getCustomerSearchFields(customer: CustomerRecord): string[] {
    return [
      customer.customer_number,
      customer.last_name_company,
      customer.name_addition,
      customer.street,
      customer.postal_code,
      customer.city,
      customer.email,
    ]
      .filter((value) => value !== null && value !== undefined && String(value).trim() !== '')
      .map((value) => this.normalizeCustomerSearchTerm(String(value)));
  }

  private customerFieldMatchesToken(field: string, token: string): boolean {
    if (field.includes(token)) {
      return true;
    }
    const compactField = field.replace(/[\s.\-_/]/g, '');
    const compactToken = token.replace(/[\s.\-_/]/g, '');
    return compactToken.length > 0 && compactField.includes(compactToken);
  }

  private customerMatchesSearch(customer: CustomerRecord, searchTerm: string): boolean {
    const tokens = this.normalizeCustomerSearchTerm(searchTerm).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      return true;
    }
    const fields = this.getCustomerSearchFields(customer);
    return tokens.every((token) => fields.some((field) => this.customerFieldMatchesToken(field, token)));
  }

  // Navigation method
  goBack() {
    this.router.navigate(['/admin']);
  }
}
