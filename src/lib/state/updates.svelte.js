// Keeps installed copies current without a visit to the website: the app checks
// for a new version on launch, whenever it comes back to the foreground, when the
// connection returns, and hourly. A new version downloads in the background and
// applies when the player taps Update (or the next time the app starts from scratch).

let updateRequested = false;
let reloading = false;

function reload() {
	if (reloading) return;
	reloading = true;
	location.reload();
}

export const updates = $state({
	/** @type {ServiceWorkerRegistration | null} */
	registration: null,
	/** @type {ServiceWorker | null} */
	waiting: null,
	/** Another tab already activated the new worker; this tab reloads when the player asks. */
	reloadPending: false,
	dismissed: false,
	checking: false,
	version: '',
	/** @type {'' | 'current' | 'offline' | 'failed'} */
	lastCheck: '',

	/** @returns {boolean} */
	get ready() {
		return Boolean(updates.waiting) || updates.reloadPending;
	},

	async check() {
		if (!this.registration || this.checking) return;
		this.checking = true;
		try {
			await this.registration.update();
			this.lastCheck = 'current';
		} catch (error) {
			// Without a connection the check simply waits; anything else is a real failure.
			this.lastCheck = navigator.onLine ? 'failed' : 'offline';
			if (navigator.onLine) console.error('Update check failed:', error);
		} finally {
			this.checking = false;
		}
	},

	apply() {
		if (this.waiting && this.waiting.state !== 'redundant') {
			updateRequested = true;
			this.waiting.postMessage({ type: 'SKIP_WAITING' });
			return;
		}
		if (this.reloadPending) reload();
	},

	/**
	 * Asks the active worker which build it serves.
	 * @param {ServiceWorkerRegistration} registration
	 */
	readVersion(registration) {
		const active = registration.active;
		if (!active) return;
		const channel = new MessageChannel();
		channel.port1.onmessage = ({ data }) => (this.version = String(data));
		active.postMessage({ type: 'VERSION' }, [channel.port2]);
	}
});

/** Registers the service worker and watches for new versions. */
export function registerServiceWorker() {
	if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
	const sw = navigator.serviceWorker;
	let controlled = !!sw.controller;

	/** @param {ServiceWorker} worker */
	function setWaiting(worker) {
		updates.waiting = worker;
		worker.addEventListener('statechange', () => {
			if (worker.state === 'redundant' && updates.waiting === worker) {
				updates.waiting = null;
				updateRequested = false;
			}
		});
	}

	/** @param {ServiceWorkerRegistration} reg */
	function watch(reg) {
		if (reg.waiting && sw.controller) setWaiting(reg.waiting);
		function watchInstalling() {
			const worker = reg.installing;
			worker?.addEventListener('statechange', () => {
				if (worker.state === 'installed' && sw.controller) setWaiting(worker);
			});
		}
		reg.addEventListener('updatefound', watchInstalling);
		watchInstalling();
	}

	/** @param {ServiceWorker | null} next */
	function syncWaiting(next) {
		if (next && next !== updates.waiting) setWaiting(next);
		else updates.waiting = next;
	}

	sw.addEventListener('controllerchange', () => {
		// The first install claims the page and needs no reload; later changes are updates.
		if (!controlled) {
			controlled = true;
			return;
		}
		if (updateRequested) {
			reload();
			return;
		}
		// Another tab activated the new worker; keep an active run (like Blitz) intact until the player asks to update.
		syncWaiting(updates.registration?.waiting ?? null);
		updates.reloadPending = true;
	});

	const check = () => {
		if (document.visibilityState === 'visible') updates.check();
	};
	sw.register('./service-worker.js', { updateViaCache: 'none' }).then(
		(reg) => {
			updates.registration = reg;
			watch(reg);
			check();
		},
		(error) => console.warn('Offline play is unavailable:', error)
	);
	sw.ready.then((reg) => updates.readVersion(reg));
	document.addEventListener('visibilitychange', check);
	addEventListener('online', check);
	setInterval(check, 60 * 60 * 1000);
}
