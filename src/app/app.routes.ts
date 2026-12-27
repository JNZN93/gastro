import { Routes } from '@angular/router';
// import { ProductCatalogComponent } from './product-catalog/product-catalog.component';
import { LoginComponent } from './login/login.component';
import { RegistrationComponent } from './registration/registration.component';
import { HeaderComponent } from './header/header.component';
import { LoadingScreenComponent } from './loading-screen/loading-screen.component';
import { AdminComponent } from './admin/admin.component';
import { GuestLinkComponent } from './guest-link/guest-link.component';
import { VerifyComponent } from './verify/verify.component';
import { PrivacyPolicyComponent } from './privacy-policy/privacy-policy.component';
import { ImpressComponent } from './impress/impress.component';
import { ProductManagementComponent } from './product-management/product-management.component';
import { EmployeesComponent } from './employees/employees.component';
import { LabelManagementComponent } from './label-management/label-management.component';
import { CustomerOrdersComponent } from './customer-orders/customer-orders.component';
import { OrderOverviewComponent } from './order-overview/order-overview.component';
import { UserManagementComponent } from './user-management/user-management.component';
import { CategoryDetailComponent } from './category-detail/category-detail.component';
import { RoutePlanningComponent } from './route-planning/route-planning.component';
import { ReportsComponent } from './reports/reports.component';
import { OffersComponent } from './offers/offers.component';
import { AuthGuard } from './auth.guard';
import { AdminAuthGuard } from './admin-auth.guard';
import { OfferFlyerComponent } from './offer-flyer/offer-flyer.component';
import { OpenInvoicesComponent } from './open-invoices/open-invoices.component';
import { CustomerPriceOverviewComponent } from './customer-price-overview/customer-price-overview.component';
import { DeviceTrackingComponent } from './device-tracking/device-tracking.component';
import { InventoryComponent } from './inventory/inventory.component';

export const routes: Routes = [
    { 
        path: '', 
        loadComponent: () => import('./product-catalog/product-catalog.component').then(m => m.ProductCatalogComponent)
    },
    { path: 'loading', component: LoadingScreenComponent },
    { path: 'login', component: LoginComponent },
    { 
        path: 'products', 
        loadComponent: () => import('./product-catalog/product-catalog.component').then(m => m.ProductCatalogComponent)
    },
    { path: 'registration', component: RegistrationComponent },
    { path: 'admin', component: AdminComponent, canActivate: [AuthGuard]},
    { path: 'open-invoices', component: OpenInvoicesComponent, canActivate: [AdminAuthGuard]},
    { path: 'guest-link', component: GuestLinkComponent, canActivate: [AdminAuthGuard]},
    { path: 'inventory', component: InventoryComponent, canActivate: [AuthGuard]},
    { path: 'verify', component: VerifyComponent},
    { path: 'privacy', component: PrivacyPolicyComponent},
    { path: 'impress', component: ImpressComponent},
    { path: 'product-management', component: ProductManagementComponent, canActivate: [AuthGuard] },
    { path: 'employees', component: EmployeesComponent, canActivate: [AdminAuthGuard] },
    { path: 'label-management', component: LabelManagementComponent, canActivate: [AuthGuard] },
    { path: 'customer-orders', component: CustomerOrdersComponent, canActivate: [AuthGuard] },
    { path: 'order-overview', component: OrderOverviewComponent, canActivate: [AuthGuard] },
    { path: 'user-management', component: UserManagementComponent, canActivate: [AdminAuthGuard] },
    {
        path: 'zwei-faktor',
        loadComponent: () => import('./two-factor/two-factor-settings.component').then(m => m.TwoFactorSettingsComponent),
        canActivate: [AdminAuthGuard]
    },
    { path: 'route-planning', component: RoutePlanningComponent, canActivate: [AuthGuard] },
    { path: 'reports', component: ReportsComponent, canActivate: [AdminAuthGuard] },
    { path: 'offers', component: OffersComponent, canActivate: [AdminAuthGuard] },
    { path: 'offers/:id/flyer', component: OfferFlyerComponent, canActivate: [AdminAuthGuard] },
    { path: 'customer-price-overview', component: CustomerPriceOverviewComponent, canActivate: [AdminAuthGuard] },
    { path: 'device-tracking', component: DeviceTrackingComponent, canActivate: [AdminAuthGuard] },
    {
        path: 'picking',
        loadChildren: () =>
            import('./features/picking/picking.routes').then((m) => m.PICKING_ROUTES),
        canActivate: [AuthGuard],
    },
    {
        path: 'mitarbeiterplanung',
        loadChildren: () =>
            import('./features/employee-planning/employee-planning.routes').then(
                (m) => m.EMPLOYEE_PLANNING_ROUTES
            ),
        canActivate: [AdminAuthGuard],
    },
    { path: 'category/:categoryName', component: CategoryDetailComponent },
    // Neue Route für kundenspezifische Bestellungen (öffentlich zugänglich)
    { 
        path: 'customer-order/:token', 
        loadComponent: () => import('./customer-order-public/customer-order-public.component').then(m => m.CustomerOrderPublicComponent)
    },
    {
        path: 'customer-order/:token/review',
        loadComponent: () => import('./public-order-review/public-order-review.component').then(m => m.PublicOrderReviewComponent)
    },
    {
        path: 'customer-order/:token/image/:articleNumber',
        loadComponent: () => import('./public-image-viewer/public-image-viewer.component').then(m => m.PublicImageViewerComponent)
    }
];
