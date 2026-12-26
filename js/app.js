import { isFirebaseConfigured } from './config.js';
import { state, subscribe, setState, setRoute, showToast } from './state.js';
import {
  initAuth,
  signInEmail,
  signUpEmail,
  signInGuest,
  logout,
  getFriendlyAuthError
} from './auth.js';
import { subscribeUserData } from './db.js';
import { escapeHtml } from './math.js';
import {
  renderDashboard,
  renderRoadmapPlaceholder,
  renderArchitecture,
  renderSettings
} from './ui-dashboard.js';
import {
  renderJournal,
  openTradeModal,
  openTradeDetailModal,
  closeModal
} from './ui-journal.js';
import { renderStrategies } from './ui-strategies.js';
import { renderAnalytics } from './ui-analytics.js';

const ROUTE_TITLES = {
  dashboard: 'Dashboard',
  journal: 'Trade Journal',
  strategies: 'Strategies',
  analytics: 'Analytics',
  psychology: 'Psychology',
  accounts: 'Architecture',
  settings: 'Settings'
};

let unsubUserData = null;

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('mobile-backdrop')?.classList.remove('open');
}

function openAuthModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;

  let mode = 'signin';

  function renderModal() {
    root.innerHTML = `
      <div class="modal-overlay" id="auth-overlay">
        <div class="modal modal-sm">
          <div class="modal-header">
            <div class="modal-title">${mode === 'signin' ? 'Sign In' : 'Create Account'}</div>
            <button class="icon-btn" id="auth-close">&times;</button>
          </div>

          <div class="modal-body">
            ${
              !isFirebaseConfigured
                ? `
              <div class="card" style="border-color:rgba(245,158,11,0.4);">
                <div class="card-body text-secondary" style="font-size:12px;">
                  <strong>Firebase keys not added yet.</strong><br/>
                  Paste your Firebase Web App config into <span class="mono">js/config.js</span> to enable accounts and cloud sync.
                </div>
              </div>
            `
                : ''
            }

            <div class="tabs">
              <button type="button" class="tab ${mode === 'signin' ? 'active' : ''}" data-auth-tab="signin">Sign In</button>
              <button type="button" class="tab ${mode === 'signup' ? 'active' : ''}" data-auth-tab="signup">Sign Up</button>
            </div>

            <form id="auth-form" style="display:flex;flex-direction:column;gap:12px;">
              ${
                mode === 'signup'
                  ? `
                <div class="form-group">
                  <label class="form-label">Display Name</label>
                  <input id="auth-name" class="input" type="text" placeholder="Optional" />
                </div>
              `
                  : ''
              }

              <div class="form-group">
                <label class="form-label">Email</label>
                <input id="auth-email" class="input" type="email" required placeholder="you@example.com" />
              </div>

              <div class="form-group">
                <label class="form-label">Password</label>
                <input id="auth-pass" class="input" type="password" required minlength="6" placeholder="••••••••" />
              </div>

              <button type="submit" id="auth-submit" class="btn btn-primary btn-full">
                ${mode === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            <button type="button" id="auth-guest-btn" class="btn btn-secondary btn-full">
              Instant Guest Session
            </button>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#auth-close').addEventListener('click', closeModal);
    root.querySelector('#auth-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'auth-overlay') closeModal();
    });

    root.querySelectorAll('[data-auth-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        mode = tab.dataset.authTab;
        renderModal();
      });
    });

    root.querySelector('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = root.querySelector('#auth-email').value;
      const pass = root.querySelector('#auth-pass').value;
      const name = root.querySelector('#auth-name')?.value || '';
      const btn = root.querySelector('#auth-submit');

      btn.disabled = true;
      btn.textContent = 'Please wait...';

      try {
        if (mode === 'signin') {
          await signInEmail(email, pass);
          showToast('Signed in', 'success');
        } else {
          await signUpEmail(email, pass, name);
          showToast('Account created', 'success');
        }
        closeModal();
      } catch (err) {
        showToast(getFriendlyAuthError(err), 'error');
        btn.disabled = false;
        btn.textContent = mode === 'signin' ? 'Sign In' : 'Create Account';
      }
    });

    root.querySelector('#auth-guest-btn').addEventListener('click', async () => {
      try {
        await signInGuest();
        showToast('Started isolated guest session', 'success');
        closeModal();
      } catch (err) {
        showToast(getFriendlyAuthError(err), 'error');
      }
    });
  }

  renderModal();
}

async function handleSignOut() {
  try {
    await logout();
    showToast('Signed out', 'info');
  } catch (err) {
    showToast(err.message || 'Sign out failed', 'error');
  }
}

function renderShell() {
  const titleEl = document.getElementById('page-title');
  const badgeEl = document.getElementById('mode-badge');
  const authBtn = document.getElementById('topbar-auth-btn');
  const userHost = document.getElementById('sidebar-user');

  if (titleEl) titleEl.textContent = ROUTE_TITLES[state.route] || 'EdgeLedger';

  if (badgeEl) {
    if (state.user) {
      badgeEl.textContent = 'Cloud Synced';
      badgeEl.className = 'badge badge-live';
    } else {
      badgeEl.textContent = 'Preview Mode';
      badgeEl.className = 'badge badge-muted';
    }
  }

  if (authBtn) {
    authBtn.textContent = state.user ? 'Sign Out' : 'Sign In';
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === state.route);
  });

  if (userHost) {
    if (state.user) {
      const label = state.profile.displayName || state.user.displayName || state.user.email || 'Guest Trader';
      const initials = label.slice(0, 2).toUpperCase();
      const sub = state.user.email || `UID: ${state.user.uid.slice(0, 8)}...`;
      userHost.innerHTML = `
        <div class="user-card">
          <div class="avatar">${escapeHtml(initials)}</div>
          <div class="user-meta">
            <span class="user-name">${escapeHtml(label)}</span>
            <span class="user-role mono">${escapeHtml(sub)}</span>
          </div>
        </div>
      `;
    } else {
      userHost.innerHTML = `
        <div class="user-card">
          <div class="avatar">PR</div>
          <div class="user-meta">
            <span class="user-name">Preview Mode</span>
            <span class="user-role">Not signed in</span>
          </div>
        </div>
      `;
    }
  }
}

function renderActiveView() {
  const view = document.getElementById('app-view');
  if (!view) return;

  renderShell();

  if (state.route === 'dashboard') {
    renderDashboard(view, {
      onInspectTrade: (trade) => openTradeDetailModal(trade),
      onOpenAuth: openAuthModal
    });
  } else if (state.route === 'journal') {
    renderJournal(view, { onOpenAuth: openAuthModal });
  } else if (state.route === 'strategies') {
    renderStrategies(view, {
      onOpenAuth: openAuthModal,
      onLogTradeWithStrategy: (strategyId) => openTradeModal(null, strategyId),
      onInspectTrade: (trade) => openTradeDetailModal(trade)
    });
  } else if (state.route === 'analytics') {
    renderAnalytics(view, { onOpenAuth: openAuthModal });
  } else if (state.route === 'accounts') {
    renderArchitecture(view);
  } else if (state.route === 'settings') {
    renderSettings(view, {
      onOpenAuth: openAuthModal,
      onSignOut: handleSignOut
    });
  } else {
    renderRoadmapPlaceholder(view, state.route);
  }
}

function bindGlobalEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      setRoute(btn.dataset.route);
      closeMobileSidebar();
    });
  });

  document.getElementById('sidebar-toggle')?.addEventListener('click', () => {
    document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed');
  });

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
    document.getElementById('mobile-backdrop')?.classList.toggle('open');
  });

  document.getElementById('mobile-backdrop')?.addEventListener('click', closeMobileSidebar);

  document.getElementById('topbar-auth-btn')?.addEventListener('click', () => {
    if (state.user) {
      handleSignOut();
    } else {
      openAuthModal();
    }
  });

  document.getElementById('topbar-new-trade')?.addEventListener('click', () => {
    if (!state.user) {
      showToast('Sign in or start a guest session to log trades.', 'info');
      openAuthModal();
      return;
    }
    openTradeModal(null);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const lightbox = document.getElementById('lightbox-root');
      if (lightbox && lightbox.innerHTML) {
        lightbox.innerHTML = '';
      } else {
        closeModal();
      }
    }
  });
}

function bootstrap() {
  bindGlobalEvents();
  subscribe(renderActiveView);
  renderActiveView();

  initAuth((user) => {
    if (unsubUserData) {
      unsubUserData();
      unsubUserData = null;
    }

    if (!user) {
      setState({
        user: null,
        authReady: true,
        profile: { displayName: '', currency: 'USD' },
        trades: [],
        strategies: []
      });
      return;
    }

    setState({ user, authReady: true });

    unsubUserData = subscribeUserData(user.uid, {
      onProfile: (profile) => setState({ profile }),
      onTrades: (trades) => setState({ trades }),
      onStrategies: (strategies) => setState({ strategies }),
      onError: (err) => showToast(err.message || 'Database sync error', 'error')
    });
  });
}

bootstrap();