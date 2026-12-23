/* ==================================================================================================
MODULE BOUNDARY: Synced Remote Table Runtime
================================================================================================== */

import { createSeatActionControls } from "./shared/humanTurnController.js";
import { connectPlayer } from "./shared/multiplayer.js";
import { initSound, initSoundButton, playTurnChime } from "./shared/sound.js";
import {
	clearChipTransferAnimation,
	clearRenderedSeat,
	clearWinnerReaction,
	getSeatSlot,
	initAmountAnimations,
	initCardBacks,
	renderChipAmount,
	renderChipStacks,
	renderChipTransferAnimation,
	renderCommunityCards,
	renderNotificationBar,
	renderProjectedSeat,
	renderSeatActionLabel,
	showWinnerReaction,
} from "./shared/tableViewRenderer.js";

/* --------------------------------------------------------------------------------------------------
Constants And DOM References
---------------------------------------------------------------------------------------------------*/

const notificationEl = document.getElementById("notification");
const potEl = document.getElementById("pot");
const communityCardSlots = document.querySelectorAll("#community-cards .cardslot");
const tableRenderTarget = {
	potEl,
	chipTransferTimer: null,
	activeChipTransferId: null,
	activeChipTransferState: null,
};
const foldButton = document.getElementById("fold-button");
const actionButton = document.getElementById("action-button");
const amountControls = document.getElementById("amount-controls");
const amountDecrementButton = document.getElementById("amount-decrement-button");
const amountSlider = document.getElementById("amount-slider");
const amountIncrementButton = document.getElementById("amount-increment-button");
const sliderOutput = document.querySelector("output");
const remoteSwitchLink = document.getElementById("remote-switch-link");
const soundButton = document.getElementById("sound-button");
const seatRefs = Array.from(document.querySelectorAll(".seat")).map((seatEl, seatSlot) => ({
	seatSlot,
	seatEl,
	cardEls: seatEl.querySelectorAll(".card"),
	nameEl: seatEl.querySelector("h3"),
	totalEl: seatEl.querySelector(".chips .total"),
	betEl: seatEl.querySelector(".chips .bet"),
	stackChipEls: seatEl.querySelectorAll(".stack-visual img"),
	dealerEl: seatEl.querySelector(".dealer"),
	smallBlindEl: seatEl.querySelector(".small-blind"),
	bigBlindEl: seatEl.querySelector(".big-blind"),
	winProbabilityEl: seatEl.querySelector(".win-probability"),
	handStrengthEl: seatEl.querySelector(".hand-strength"),
	actionLabelTimer: null,
	winnerReactionEl: seatEl.querySelector(".winner-reaction"),
	winnerReactionTimer: null,
}));
const DEFAULT_NOTIFICATION = "Waiting for updates...";
let player = null;
let ownSeatIndex = null;
let seatCount = null;
const actionControls = createSeatActionControls({
	switchLink: remoteSwitchLink,
	sendAction: (turnToken, request) => player.sendAction(turnToken, request),
	visibleElements: [
		foldButton,
		actionButton,
		amountControls,
	],
	foldButton,
	actionButton,
	amountSlider,
	sliderOutput,
	decrementButton: amountDecrementButton,
	incrementButton: amountIncrementButton,
	onNewTurn: () => playTurnChime(),
});

function setNotification(message) {
	renderNotificationBar(notificationEl, [], message || DEFAULT_NOTIFICATION);
}

function renderNotifications(messages = []) {
	renderNotificationBar(notificationEl, messages, DEFAULT_NOTIFICATION);
}

function findSeatRef(publicSeat) {
	if (ownSeatIndex !== null) {
		return seatRefs[getSeatSlot(publicSeat.seatIndex, seatCount, ownSeatIndex)];
	}
	return seatRefs[publicSeat.seatSlot];
}

function getRemotePlayerRenderData(playersPublic = []) {
	return playersPublic
		.map((publicSeat) => {
			const seatRef = findSeatRef(publicSeat);
			if (!seatRef) {
				return null;
			}
			return {
				seatIndex: publicSeat.seatIndex,
				chips: publicSeat.chips,
				totalEl: seatRef.totalEl,
				stackChipEls: seatRef.stackChipEls,
			};
		})
		.filter((player) => player !== null);
}

function clearTable() {
	actionControls.hide();
	clearChipTransferAnimation(tableRenderTarget);
	seatRefs.forEach(clearRenderedSeat);
	renderCommunityCards(communityCardSlots, []);
	renderChipAmount(potEl, 0, { instant: true });
}

export function applyRemoteState({ table: tableView, seat: seatView, turn }, enabled) {
	seatCount = tableView.seatCount;
	if (seatView) {
		ownSeatIndex = seatView.seatIndex;
	}
	const playersPublic = Array.isArray(tableView.playersPublic) ? tableView.playersPublic : [];
	seatRefs.forEach(clearRenderedSeat);
	playersPublic.forEach((publicSeat) => {
		const seatRef = findSeatRef(publicSeat);
		if (!seatRef) {
			return;
		}

		renderProjectedSeat(seatRef, publicSeat, {
			activeSeatIndex: tableView.activeSeatIndex,
			ownSeatIndex,
			ownSeatView: seatView,
		});
		renderSeatActionLabel(seatRef, {
			playerName: publicSeat.name,
			actionName: publicSeat.actionState?.name,
			labelUntil: publicSeat.actionState?.labelUntil,
		});
		if (publicSeat.winnerReaction?.emoji) {
			showWinnerReaction(
				seatRef,
				publicSeat.winnerReaction.emoji,
				publicSeat.winnerReaction.visibleUntil,
			);
		} else {
			clearWinnerReaction(seatRef);
		}
	});
	const remotePlayerRenderData = getRemotePlayerRenderData(playersPublic);
	renderChipStacks(remotePlayerRenderData);
	renderChipAmount(potEl, tableView.pot ?? 0);
	if (tableView.chipTransfer) {
		renderChipTransferAnimation(tableRenderTarget, {
			finalPot: tableView.pot ?? 0,
			players: remotePlayerRenderData,
			chipTransfer: tableView.chipTransfer,
		});
	} else {
		clearChipTransferAnimation(tableRenderTarget);
	}
	renderCommunityCards(communityCardSlots, tableView.communityCards);
	if (seatView) {
		actionControls.render(seatView, turn, enabled);
	} else {
		actionControls.hide();
	}
	renderNotifications(tableView.notifications);
}

/* --------------------------------------------------------------------------------------------------
Bootstrap
---------------------------------------------------------------------------------------------------*/

export function startGuestTable(connection, switchUrl) {
	player = connection;
	document.body.id = "remote-table";
	if (switchUrl) {
		remoteSwitchLink.href = switchUrl;
	} else {
		for (const seat of seatRefs) {
			seat.seatEl.querySelector(".rotate").classList.remove("hidden");
		}
	}
	actionControls.init();
	initAmountAnimations({ waitForFirstSync: true });
}

export function disconnectGuest(closed) {
	if (closed) {
		clearTable();
		setNotification("Table unavailable.");
	} else {
		actionControls.hide();
		setNotification("Connection lost.");
	}
}

function init() {
	initCardBacks();
	initSound();
	initSoundButton(soundButton);
	actionControls.init();
	clearTable();
	player = connectPlayer({
		switchLink: remoteSwitchLink,
		onState: applyRemoteState,
		onActionError: () => setNotification("Action request failed."),
		onDisconnect: disconnectGuest,
	});
	setNotification(player ? "Loading table..." : "Missing table link.");
	initAmountAnimations({ waitForFirstSync: true });
}

if (document.body.id === "remote-table") {
	globalThis.remoteTable = { init };
	init();
}
