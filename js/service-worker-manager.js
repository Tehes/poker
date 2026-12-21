/* --------------------------------------------------------------------------------------------------
 * Project detection
 * - GitHub Pages: user.github.io/projectname/... -> slug = "projectname", scope = /projectname/
 * - Everything else (localhost, custom domain): whole origin is one project for cache naming
 * - All hosts: the scope is the directory above js/, preserving its case even on nested pages
 -------------------------------------------------------------------------------------------------- */
const PROJECT_SCOPE = new URL("../", import.meta.url);
const SW_URL = new URL("service-worker.js", PROJECT_SCOPE).href;
const IS_GITHUB_PAGES = PROJECT_SCOPE.hostname.endsWith(".github.io");
const PROJECT_SLUG = IS_GITHUB_PAGES
	? PROJECT_SCOPE.pathname.split("/")[1].toLowerCase()
	: PROJECT_SCOPE.hostname.replace(/[^\w-]/g, "_").toLowerCase();
const SW_CACHE_PREFIX = `${PROJECT_SLUG}-cache-`;
const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;

let initialized = false;
let registration;
let checkingForUpdates = false;
let lastUpdateCheck = -Infinity;
let updateAvailable = false;

function isUpdateAvailable() {
	return updateAvailable;
}

async function shouldSkipServiceWorker(swUrl) {
	try {
		const response = await fetch(swUrl, {
			method: "HEAD",
			cache: "no-store",
		});

		if (response.redirected) {
			console.log(
				`Service Worker skipped: ${swUrl} redirects to ${response.url}. Use the canonical host for PWA features.`,
			);
			return true;
		}

		if (!response.ok) {
			console.log(
				`Service Worker skipped: ${swUrl} returned status ${response.status}.`,
			);
			return true;
		}
	} catch (error) {
		console.log("Service Worker preflight check failed, trying to register anyway:", error);
	}

	return false;
}

async function checkForUpdates() {
	const now = Date.now();
	if (checkingForUpdates || now - lastUpdateCheck < UPDATE_CHECK_INTERVAL) {
		return;
	}

	checkingForUpdates = true;
	lastUpdateCheck = now;

	try {
		if (!registration) {
			if (await shouldSkipServiceWorker(SW_URL)) {
				return;
			}

			registration = await navigator.serviceWorker.register(SW_URL, {
				scope: PROJECT_SCOPE.href,
				updateViaCache: "none",
			});
		}

		if (!registration.installing) {
			await registration.update();
		}
	} catch (error) {
		console.warn("Service Worker registration or update check failed:", error);
	} finally {
		checkingForUpdates = false;
	}
}

async function unregisterServiceWorkers() {
	const registrations = await navigator.serviceWorker.getRegistrations();
	let changedSomething = false;

	if (registrations.length) {
		// Only unregister SWs whose scope belongs to this project
		const projectRegistrations = registrations.filter(
			(r) => r.scope.startsWith(PROJECT_SCOPE.href),
		);

		if (projectRegistrations.length) {
			await Promise.all(projectRegistrations.map((r) => r.unregister()));
			changedSomething = true;
		}
	}

	if ("caches" in globalThis) {
		const keys = await caches.keys();

		// Remove only Service Worker caches for this project:
		// - SW caches start with "<slug>-cache-"
		// - Data / app caches can use "<slug>-data-cache" and are not touched here
		const swCaches = keys.filter(
			(k) => k.startsWith(SW_CACHE_PREFIX) && !k.includes("-data-cache"),
		);

		if (swCaches.length) {
			await Promise.all(swCaches.map((k) => caches.delete(k)));
			changedSomething = true;
		}
	}

	if (changedSomething) {
		console.log(
			`Service workers and SW caches for project "${PROJECT_SLUG}" cleared. Reloading page...`,
		);
		globalThis.location.reload();
	} else {
		console.log(
			`No service worker or SW caches found for project "${PROJECT_SLUG}". Not reloading again.`,
		);
	}
}

function initServiceWorker({ useServiceWorker, autoReloadOnSwUpdate }) {
	if (initialized || !("serviceWorker" in navigator)) {
		return;
	}

	// A root registration on GitHub Pages would also control other project sites.
	if (IS_GITHUB_PAGES && !PROJECT_SLUG) {
		return;
	}

	initialized = true;
	if (!useServiceWorker) {
		unregisterServiceWorkers().catch((error) => {
			console.warn("Service Worker cleanup failed:", error);
		});
		return;
	}

	let controller = navigator.serviceWorker.controller;
	navigator.serviceWorker.addEventListener("controllerchange", () => {
		// The first claim establishes the baseline for later updates in this document.
		const previous = controller;
		controller = navigator.serviceWorker.controller;
		if (!previous || !controller || previous === controller) {
			return;
		}
		if (autoReloadOnSwUpdate && updateAvailable) {
			return;
		}

		updateAvailable = true;
		document.dispatchEvent(new CustomEvent("appupdate"));

		if (!autoReloadOnSwUpdate) {
			return;
		}

		if (navigator.onLine) {
			globalThis.location.reload();
		} else {
			globalThis.addEventListener("online", () => globalThis.location.reload(), { once: true });
		}
	});

	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") {
			checkForUpdates();
		}
	});

	checkForUpdates();
}

export { initServiceWorker, isUpdateAvailable };
