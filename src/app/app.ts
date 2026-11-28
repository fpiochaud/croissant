import { Component, inject, signal, computed } from '@angular/core';
import { CroissantService } from './croissant.service';
import { environment } from '../environments/environment';
import { LoginComponent } from './component/login/login.component';
import { HeaderComponent } from './component/header/header.component';
import { SyncBarComponent } from './component/sync-bar/sync-bar.component';
import { NavigationComponent } from './component/navigation/navigation.component';
import { RotationComponent } from './component/rotation/rotation.component';
import { RemplacementComponent } from './component/remplacement/remplacement.component';
import { HistoriqueComponent } from './component/historique/historique.component';
import { RappelsComponent } from './component/rappels/rappels.component';
import { ParametresComponent } from './component/parametres/parametres.component';
import { AdminComponent } from './component/admin/admin.component';
import { ModauxComponent } from './component/modaux/modaux.component';

async function checkForAppUpdate(): Promise<void> {
  if (!environment.production) return;
  try {
    const res = await fetch('/index.html', { cache: 'no-cache' });
    if (!res.ok) return;
    const html = await res.text();
    const serverScripts = [...html.matchAll(/src="([^"]+\.js)"/g)].map(m => m[1]);
    if (serverScripts.length === 0) return;
    const loadedSrcs = Array.from(document.scripts).map(s => s.src);
    const isStale = serverScripts.some(src => !loadedSrcs.some(loaded => loaded.endsWith(src)));
    if (isStale) window.location.reload();
  } catch { /* réseau indisponible, on ignore */ }
}

const BASE_TABS = ['rotation', 'remplacement', 'historique', 'rappels', 'params'] as const;
type Tab = typeof BASE_TABS[number] | 'admin';

@Component({
  selector: 'app-root',
  imports: [
    LoginComponent, HeaderComponent, SyncBarComponent, NavigationComponent,
    RotationComponent, RemplacementComponent, HistoriqueComponent,
    RappelsComponent, ParametresComponent, AdminComponent, ModauxComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  croissant = inject(CroissantService);

  constructor() { checkForAppUpdate(); }

  private static readonly MONTH_IMAGES = [
    'janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre',
  ];
  private static readonly FALLBACK_LOADING_IMAGE = 'croissantsgirl.webp';

  // Calculé une seule fois au démarrage : l'image reste celle du mois de chargement.
  readonly loadingImage = `${App.MONTH_IMAGES[new Date().getMonth()]}.webp`;

  // Mois sans image dédiée dans public/ → image par défaut.
  onLoadingImageError(event: Event) {
    const img = event.target as HTMLImageElement;
    if (!img.src.endsWith(App.FALLBACK_LOADING_IMAGE)) img.src = App.FALLBACK_LOADING_IMAGE;
  }

  private touchStartX  = 0;
  private touchStartY  = 0;
  private swipeDir: 'h' | 'v' | null = null;

  private dragOffset = signal(0);
  isDragging         = signal(false);
  noTransition       = signal(false);

  // Ordre des onglets affichés — dépend du rôle (l'onglet admin n'existe que pour les admins),
  // donc recalculé plutôt que constant pour garder les index de swipe cohérents avec le DOM.
  private tabs = computed<Tab[]>(() =>
    this.croissant.isAdmin() ? [...BASE_TABS, 'admin'] : [...BASE_TABS]
  );

  private tabIndex = computed(() => this.tabs().indexOf(this.croissant.activeTab() as Tab));

  trackTransform = computed(() =>
    `translateX(calc(${-this.tabIndex() * 100}% + ${this.dragOffset()}px))`
  );

  onTouchStart(e: TouchEvent): void {
    this.touchStartX = e.touches[0].clientX;
    this.touchStartY = e.touches[0].clientY;
    this.swipeDir    = null;
    this.dragOffset.set(0);
  }

  // Avec touch-action:pan-y sur le viewport, le navigateur gère le scroll vertical
  // nativement et nous envoie les touchmove sans qu'on ait besoin de preventDefault.
  onTouchMove(e: TouchEvent): void {
    const dx = e.touches[0].clientX - this.touchStartX;
    const dy = e.touches[0].clientY - this.touchStartY;

    if (this.swipeDir === null) {
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      this.swipeDir = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    }

    if (this.swipeDir === 'v') return;

    this.isDragging.set(true);
    this.dragOffset.set(dx);
  }

  onTouchEnd(): void {
    if (!this.isDragging()) { this.reset(); return; }

    const offset    = this.dragOffset();
    const threshold = window.innerWidth * 0.2;
    const idx       = this.tabIndex();
    const tabs      = this.tabs();

    this.isDragging.set(false);
    this.dragOffset.set(0);

    if (Math.abs(offset) >= threshold) {
      const nextIdx = offset < 0
        ? (idx + 1) % tabs.length
        : (idx - 1 + tabs.length) % tabs.length;

      const isWrap = (offset < 0 && idx === tabs.length - 1)
                  || (offset > 0 && idx === 0);

      if (isWrap) {
        this.noTransition.set(true);
        this.croissant.openTab(tabs[nextIdx]);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => this.noTransition.set(false))
        );
      } else {
        this.croissant.openTab(tabs[nextIdx]);
      }
    }

    this.reset();
  }

  private reset(): void {
    this.isDragging.set(false);
    this.dragOffset.set(0);
    this.swipeDir = null;
  }
}
