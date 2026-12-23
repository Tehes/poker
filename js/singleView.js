/* ==================================================================================================
MODULE BOUNDARY: Synced Single-Seat Runtime
================================================================================================== */

import { createSeatActionControls } from "./shared/humanTurnController.js";
import { connectPlayer } from "./shared/multiplayer.js";
import { initSound, initSoundButton, playTurnChime } from "./shared/sound.js";
import { initAmountAnimations, renderChipAmount, renderChipStack, renderSeatBet } from "./shared/tableViewRenderer.js";

/* --------------------------------------------------------------------------------------------------
Variables
---------------------------------------------------------------------------------------------------*/

const singleViewEl = document.getElementById("single");
const cardSlots = document.querySelectorAll(".hole-cards img");
const nameBadge = document.querySelector("h3");
const chipRowEl = document.querySelector(".chips");
const stackChipEls = chipRowEl.querySelectorAll(".stack-visual img");
const chipsEl = document.querySelector(".total");
const betEl = document.querySelector(".bet");
const potEl = document.querySelector("#pot");
const notificationsEl = document.querySelector("#singleview-notifications");
const handStrengthEl = document.querySelector("#single .hand-strength");
const winProbabilityEl = document.querySelector("#single .win-probability");
const singleActionPanelEl = document.getElementById("single-action-panel");
const singleFoldButton = document.getElementById("single-fold-button");
const singleActionButton = document.getElementById("single-action-button");
const singleAmountControls = document.getElementById("single-amount-controls");
const singleAmountDecrementButton = document.getElementById("single-amount-decrement-button");
const singleAmountSlider = document.getElementById("single-amount-slider");
const singleAmountIncrementButton = document.getElementById("single-amount-increment-button");
const singleSliderOutput = document.getElementById("single-slider-output");
const singleSwitchLink = document.getElementById("single-switch-link");
const soundButton = document.getElementById("sound-button");
const onlineOnlyElements = [betEl, potEl, singleActionPanelEl];
let player = null;
const actionControls = createSeatActionControls({
	switchLink: singleSwitchLink,
	sendAction: (turnToken, request) => player.sendAction(turnToken, request),
	visibleElements: [
		singleFoldButton,
		singleActionButton,
		singleAmountControls,
	],
	foldButton: singleFoldButton,
	actionButton: singleActionButton,
	amountSlider: singleAmountSlider,
	sliderOutput: singleSliderOutput,
	decrementButton: singleAmountDecrementButton,
	incrementButton: singleAmountIncrementButton,
	onNewTurn: () => playTurnChime(),
});

/* --------------------------------------------------------------------------------------------------
Functions
---------------------------------------------------------------------------------------------------*/

function init() {
	initSound();
	initSoundButton(soundButton);
	document.addEventListener("touchstart", function () {}, false);
	actionControls.init();
	clearSeat();
	initAmountAnimations({ waitForFirstSync: true });
	player = connectPlayer({
		switchLink: singleSwitchLink,
		onState: applyRemoteState,
		onDisconnect: (closed) => {
			if (closed) {
				clearSeat();
			} else {
				setOnlineElementsVisible(false);
			}
		},
	});
}

function clearSeat() {
	setOnlineElementsVisible(false);
	setCards(null, null);
	nameBadge.textContent = "";
	chipRowEl.classList.add("hidden");
	chipsEl.textContent = "";
}

function setCards(card1, card2, folded = false) {
	cardSlots[0].src = card1 ? `cards/${card1}.svg` : "cards/1B.svg";
	cardSlots[1].src = card2 ? `cards/${card2}.svg` : "cards/1B.svg";

	if (folded) {
		singleViewEl.classList.add("folded");
	} else {
		singleViewEl.classList.remove("folded");
	}
}

function setChips(amount, roundBet, { pot, playersPublic = [] }) {
	if (typeof amount === "number") {
		const chipLeader = Math.max(amount, ...playersPublic.map((seat) => seat.chips));
		renderChipStack(stackChipEls, amount, chipLeader);
		renderChipAmount(chipsEl, amount);
		chipRowEl.classList.remove("hidden");
	}
	if (typeof roundBet === "number") {
		renderSeatBet(betEl, roundBet);
	}
	if (typeof pot === "number") {
		renderChipAmount(potEl, pot);
	}
}

function setOnlineElementsVisible(isOnline) {
	onlineOnlyElements.forEach((el) => {
		if (!el) {
			return;
		}
		el.classList.toggle("hidden", !isOnline);
	});
	if (!isOnline) {
		notificationsEl.classList.add("hidden");
		actionControls.hide();
		clearSyncedDisplays();
	}
}

function clearSyncedDisplays() {
	renderHandStrength("");
	renderWinProbability(null, false);
}

function renderNotifications(notifications = []) {
	notificationsEl.textContent = "";
	for (const message of notifications) {
		const item = document.createElement("div");
		item.textContent = message;
		notificationsEl.appendChild(item);
	}
	notificationsEl.classList.toggle("hidden", notifications.length === 0);
}

function renderHandStrength(label) {
	if (!handStrengthEl) {
		return;
	}
	handStrengthEl.textContent = label || "";
	handStrengthEl.classList.toggle("hidden", !label);
}

function renderWinProbability(value, shouldShow) {
	if (!winProbabilityEl) {
		return;
	}
	const showValue = shouldShow && typeof value === "number";
	winProbabilityEl.textContent = showValue ? `${Math.round(value)}%` : "";
	winProbabilityEl.classList.toggle("hidden", !showValue);
}

function applyRemoteState({ table: tableView, seat: seatView, turn }, enabled) {
	if (!seatView) {
		clearSeat();
		return;
	}

	setOnlineElementsVisible(true);
	nameBadge.textContent = seatView.name;
	setCards(seatView.holeCards?.[0], seatView.holeCards?.[1], seatView.folded);
	setChips(seatView.chips, seatView.roundBet, tableView);
	renderNotifications(tableView.notifications);
	// Display values are prepared by the table before syncing.
	// The single view only applies them and does not compute odds or hand labels itself.
	renderHandStrength(seatView.handStrengthLabel || "");
	renderWinProbability(seatView.winProbability, seatView.showWinProbability === true);
	actionControls.render(seatView, turn, enabled);
}

/* --------------------------------------------------------------------------------------------------
Public API
---------------------------------------------------------------------------------------------------*/

globalThis.app = {
	init,
};

app.init();
