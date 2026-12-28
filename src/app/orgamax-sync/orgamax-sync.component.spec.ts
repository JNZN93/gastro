import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OrgamaxSyncComponent } from './orgamax-sync.component';

describe('OrgamaxSyncComponent', () => {
  let fixture: ComponentFixture<OrgamaxSyncComponent>;
  let http: HttpTestingController;
  const url = '/api/orgamax-sync';
  const text = () => fixture.nativeElement.textContent as string;
  const button = (label: string) => Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find((element) => element.textContent?.trim() === label)!;
  const respond = (body: unknown) => {
    http.expectOne({ method: 'GET', url }).flush(body as object);
    fixture.detectChanges();
  };
  const held = {
    key: { hint: 'abcd', live: true, createdAt: '2026-12-27T10:00:00Z', lastUsedAt: null },
    pendingRunId: 'r1',
    runs: [{
      id: 'r1', source: 'automatic', status: 'needs_approval', createdAt: '2026-12-27T10:00:00Z', message: 'Es wurde nichts geändert.',
      result: {
        totalProcessed: 5, newProducts: 0, updatedProducts: 0, unchangedProducts: 5, deactivatedProducts: 0,
        missingProducts: 21, priceChanges: 0, eanConflicts: 0, errors: 0,
        details: { created: [], priceChanges: [], unreadable: [], eanConflicts: [], missing: [{ articleNumber: 'A1', text: 'Öl' }] },
      },
    }],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OrgamaxSyncComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    fixture = TestBed.createComponent(OrgamaxSyncComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  it('zeigt einen neuen Schlüssel einmal an', () => {
    respond({ key: null, pendingRunId: null, runs: [] });
    button('Schlüssel erstellen').click();
    http.expectOne({ method: 'POST', url: `${url}/key` }).flush({ key: 'orgamax_neu' });
    respond({ ...held, pendingRunId: null, runs: [] });
    expect(text()).toContain('orgamax_neu');
  });

  it('öffnet den wartenden Abgleich und gibt ihn erst nach Rückfrage frei', () => {
    respond(held);
    expect(text()).toContain('Fehlende Artikel (21)');
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    button('Übernehmen').click();
    http.expectNone(`${url}/runs/r1/approve`);
    ask.and.returnValue(true);
    button('Übernehmen').click();
    http.expectOne({ method: 'POST', url: `${url}/runs/r1/approve` }).flush({});
    respond({ ...held, pendingRunId: null });
  });

  it('zeigt Fehler vom Server', () => {
    respond(held);
    button('Verwerfen').click();
    http.expectOne(`${url}/runs/r1/reject`).flush({ error: 'Wartet nicht mehr.' }, { status: 409, statusText: 'Conflict' });
    respond(held);
    expect(text()).toContain('Wartet nicht mehr.');
  });
});
