/* ==================================================================================================
MODULE BOUNDARY: Shared Table View Renderer
================================================================================================== */

// CURRENT STATE: Shared DOM renderer for host and synced table views, including transient seat and
// chip-transfer visuals.
// TARGET STATE: Stay render-only. Callers should decide poker rules, visibility policy, and flow
// timing before passing display state in.
// PUT HERE: DOM updates for seat state, table state, and transient visual effects once the caller
// already decided what should be shown.
// DO NOT PUT HERE: Poker rules, sync payload shape, polling behavior, or visibility policy.

const MAX_VISUAL_STACK_CHIPS = 10;
const CHIP_STEP = 10;
const COUNT_STEP_MS = 55;
const MAX_COUNT_MS = 400;
const amountCounters = new WeakMap();

function getSeatEl(target) {
	return target?.seatEl ?? target?.seat ?? null;
}

function getPotEl(target) {
	return target?.potEl ?? null;
}

function getNameEl(target) {
	if (target?.nameEl) {
		return target.nameEl;
	}
	const seatEl = getSeatEl(target);
	return seatEl?.querySelector("h3") ?? null;
}

function getWinnerReactionEl(target) {
	return target?.winnerReactionEl ?? null;
}

function cancelSeatActionLabelTimer(target) {
	if (!target?.actionLabelTimer) {
		return;
	}
	clearTimeout(target.actionLabelTimer);
	target.actionLabelTimer = null;
}

function cancelWinnerReactionTimer(target) {
	if (!target?.winnerReactionTimer) {
		return;
	}
	clearTimeout(target.winnerReactionTimer);
	target.winnerReactionTimer = null;
}

function cancelChipTransferTimer(target) {
	if (!target?.chipTransferTimer) {
		return;
	}
	clearTimeout(target.chipTransferTimer);
	target.chipTransferTimer = null;
}

function getPaidChipTransferAmount(transfer, startedAt, now) {
	if (!transfer || !Number.isFinite(transfer.amount)) {
		return 0;
	}

	const amount = transfer.amount;
	const durationMs = Number.isFinite(transfer.durationMs) ? transfer.durationMs : 0;
	const stepCount = Number.isFinite(transfer.stepCount) ? Math.max(0, transfer.stepCount) : 0;
	if (now < startedAt) {
		return 0;
	}
	if (durationMs <= 0 || stepCount === 0) {
		return amount;
	}

	const elapsed = now - startedAt;
	if (elapsed >= durationMs) {
		return amount;
	}

	const stepDuration = durationMs / stepCount;
	if (!Number.isFinite(stepDuration) || stepDuration <= 0) {
		return amount;
	}

	const completedSteps = Math.min(stepCount, Math.floor(elapsed / stepDuration) + 1);
	return completedSteps === stepCount
		? amount
		: Math.floor(amount * completedSteps / (stepCount * CHIP_STEP)) * CHIP_STEP;
}

function getNextChipTransferUpdateAt(chipTransfer, now) {
	const transfers = Array.isArray(chipTransfer?.transfers) ? chipTransfer.transfers : [];
	const startedAt = Number.isFinite(chipTransfer?.startedAt) ? chipTransfer.startedAt : 0;
	let nextUpdateAt = null;

	transfers.forEach((transfer) => {
		const durationMs = Number.isFinite(transfer?.durationMs) ? transfer.durationMs : 0;
		const stepCount = Number.isFinite(transfer?.stepCount) ? Math.max(0, transfer.stepCount) : 0;
		const endAt = startedAt + durationMs;

		if (now < startedAt) {
			nextUpdateAt = nextUpdateAt === null ? startedAt : Math.min(nextUpdateAt, startedAt);
			return;
		}
		if (durationMs <= 0 || stepCount === 0 || now >= endAt) {
			return;
		}

		const stepDuration = durationMs / stepCount;
		if (!Number.isFinite(stepDuration) || stepDuration <= 0) {
			nextUpdateAt = nextUpdateAt === null ? endAt : Math.min(nextUpdateAt, endAt);
			return;
		}

		const nextStepAt = Math.min(
			endAt,
			startedAt + (Math.floor((now - startedAt) / stepDuration) + 1) * stepDuration,
		);
		nextUpdateAt = nextUpdateAt === null ? nextStepAt : Math.min(nextUpdateAt, nextStepAt);
	});

	return nextUpdateAt;
}

function renderDisplayedChipTransferState(target, finalPot, players, chipTransfer, now) {
	const potEl = getPotEl(target);
	if (!potEl) {
		return { isComplete: true };
	}

	const transfers = Array.isArray(chipTransfer?.transfers) ? chipTransfer.transfers : [];
	const startedAt = Number.isFinite(chipTransfer?.startedAt) ? chipTransfer.startedAt : 0;
	const remainingBySeat = new Map();
	const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
	let remainingPot = 0;

	transfers.forEach((transfer) => {
		const amount = Number.isFinite(transfer?.amount) ? transfer.amount : 0;
		if (amount <= 0) {
			return;
		}
		const paidAmount = reducedMotion ? amount : getPaidChipTransferAmount(transfer, startedAt, now);
		const remainingAmount = Math.max(0, amount - paidAmount);
		if (remainingAmount === 0) {
			return;
		}

		remainingPot += remainingAmount;
		const seatIndex = transfer.seatIndex;
		remainingBySeat.set(seatIndex, (remainingBySeat.get(seatIndex) || 0) + remainingAmount);
	});

	renderChipAmount(potEl, finalPot + remainingPot, { instant: true });

	const displayPlayers = players.map((player) => {
		const remainingAmount = remainingBySeat.get(player.seatIndex) || 0;
		const visibleChips = player.chips - remainingAmount;
		if (player.totalEl) {
			renderChipAmount(player.totalEl, visibleChips, { instant: true });
		}
		return {
			chips: visibleChips,
			stackChipEls: player.stackChipEls,
		};
	});

	renderChipStacks(displayPlayers);

	return {
		isComplete: remainingPot === 0,
	};
}

export function getActionLabelBadgeText(actionName = "") {
	switch (actionName) {
		case "fold":
			return "Fold";
		case "check":
			return "Check";
		case "call":
			return "Call";
		case "raise":
			return "Raise";
		case "allin":
			return "All-In";
		default:
			return "";
	}
}

export function clearSeatActionLabel(target, playerName = "") {
	const seatEl = getSeatEl(target);
	const nameEl = getNameEl(target);
	cancelSeatActionLabelTimer(target);
	if (!seatEl || !nameEl) {
		return;
	}
	seatEl.classList.remove("action-label");
	nameEl.textContent = playerName;
	if (typeof target.clearActionLabelState === "function") {
		target.clearActionLabelState();
	}
}

export function renderSeatActionLabel(
	target,
	{ playerName = "", actionName = "", labelUntil = 0 } = {},
) {
	const seatEl = getSeatEl(target);
	const nameEl = getNameEl(target);
	cancelSeatActionLabelTimer(target);
	if (!seatEl || !nameEl) {
		return;
	}

	const actionLabel = getActionLabelBadgeText(actionName);
	if (!actionLabel) {
		clearSeatActionLabel(target, playerName);
		return;
	}

	seatEl.classList.add("action-label");
	nameEl.textContent = actionLabel;

	const remainingDuration = Number.isFinite(labelUntil) ? Math.max(0, labelUntil - Date.now()) : 0;
	if (remainingDuration === 0) {
		clearSeatActionLabel(target, playerName);
		return;
	}

	target.actionLabelTimer = setTimeout(() => {
		clearSeatActionLabel(target, playerName);
	}, remainingDuration);
}

function getSeatActionClassName(actionName = "") {
	switch (actionName) {
		case "check":
			return "checked";
		case "call":
			return "called";
		case "raise":
			return "raised";
		case "allin":
			return "allin";
		default:
			return "";
	}
}

export function renderSeatResolvedAction(
	target,
	{ playerName = "", actionName = "", labelUntil = 0, isFolded = false } = {},
) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	seatEl.classList.remove("checked", "called", "raised", "allin");
	const actionClassName = getSeatActionClassName(actionName);
	if (actionClassName) {
		seatEl.classList.add(actionClassName);
	}
	seatEl.classList.toggle("folded", isFolded === true);
	renderSeatActionLabel(target, {
		playerName,
		actionName,
		labelUntil,
	});
}

export function clearWinnerReaction(target) {
	const winnerReactionEl = getWinnerReactionEl(target);
	cancelWinnerReactionTimer(target);
	if (!winnerReactionEl) {
		return;
	}
	winnerReactionEl.textContent = "";
	winnerReactionEl.classList.remove("visible");
	winnerReactionEl.classList.add("hidden");
	if (typeof target.clearWinnerReactionState === "function") {
		target.clearWinnerReactionState();
	}
}

export function showWinnerReaction(target, emoji = "", visibleUntil = 0) {
	const winnerReactionEl = getWinnerReactionEl(target);
	cancelWinnerReactionTimer(target);
	if (!winnerReactionEl || !emoji) {
		clearWinnerReaction(target);
		return;
	}

	const remainingDuration = Number.isFinite(visibleUntil)
		? Math.max(0, visibleUntil - Date.now())
		: 0;
	if (remainingDuration === 0) {
		clearWinnerReaction(target);
		return;
	}

	winnerReactionEl.textContent = emoji;
	winnerReactionEl.classList.remove("visible");
	winnerReactionEl.classList.remove("hidden");
	void winnerReactionEl.offsetWidth;
	winnerReactionEl.classList.add("visible");
	target.winnerReactionTimer = setTimeout(() => {
		clearWinnerReaction(target);
	}, remainingDuration);
}

export function initAmountAnimations({ waitForFirstSync = false } = {}) {
	const amounts = document.querySelectorAll(".chips .total, #pot, #table-blinds");
	amounts.forEach((el) => {
		const value = waitForFirstSync ? null : Number.parseInt(el.textContent, 10);
		amountCounters.set(el, { value, target: value, frame: 0 });
	});
}

export function renderChipAmount(el, target, { instant = false, format = String } = {}) {
	const counter = amountCounters.get(el);
	if (!counter) {
		el.textContent = format(target);
		return;
	}

	// Remote updates can clear and redraw a seat while its count is in progress.
	if (!instant && counter.target === target) {
		el.textContent = format(counter.value);
		return;
	}
	cancelAnimationFrame(counter.frame);
	counter.target = target;
	const start = counter.value;
	const delta = target - start;
	const steps = Math.ceil(Math.abs(delta) / CHIP_STEP);
	if (instant || start === null || steps <= 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
		counter.value = target;
		el.textContent = format(target);
		return;
	}

	// Use the same frame clock for the stack and pot. Large bets can skip intermediate chips.
	const duration = Math.min(MAX_COUNT_MS, (steps - 1) * COUNT_STEP_MS);
	let startedAt;
	let step = 0;
	const tick = (now) => {
		startedAt ??= now;
		const elapsed = now - startedAt;
		const due = 1 + Math.floor(elapsed / duration * (steps - 1));
		// After a slow frame, keep small bets legible until the time limit.
		step = duration < MAX_COUNT_MS && elapsed < MAX_COUNT_MS ? Math.min(step + 1, due) : due;
		const value = step >= steps ? target : start + Math.sign(delta) * step * CHIP_STEP;
		if (counter.value !== value) {
			counter.value = value;
			el.textContent = format(value);
		}
		if (step < steps) {
			counter.frame = requestAnimationFrame(tick);
		}
	};
	el.textContent = format(start);
	counter.frame = requestAnimationFrame(tick);
}

export function renderNotificationBar(container, messages = [], fallbackText = "", animate = true) {
	if (!container) {
		return;
	}

	const normalizedMessages = Array.isArray(messages)
		? messages.filter((message) => typeof message === "string" && message.trim() !== "")
		: [];

	if (normalizedMessages.length === 0) {
		container.textContent = fallbackText;
		return;
	}

	// Keep the previous headline in place so its color can fade as it moves to second position.
	const items = container.children;
	if (!items.length) {
		container.textContent = "";
	}
	if (items[0]?.textContent !== normalizedMessages[0]) {
		const item = document.createElement("span");
		item.classList.toggle("incoming", animate);
		container.prepend(item);
	}
	normalizedMessages.forEach((message, index) => {
		const item = items[index] ?? container.appendChild(document.createElement("span"));
		if (item.textContent !== message) {
			item.textContent = message;
		}
	});
	while (items.length > normalizedMessages.length) {
		container.lastElementChild.remove();
	}
}

export function getVisualChipCount(chips, chipLeader) {
	if (chips <= 0 || chipLeader <= 0) {
		return 0;
	}

	return Math.min(
		MAX_VISUAL_STACK_CHIPS,
		Math.ceil((chips / chipLeader) * MAX_VISUAL_STACK_CHIPS),
	);
}

export function renderChipStack(stackChipEls, chips, chipLeader) {
	const visibleChips = getVisualChipCount(chips, chipLeader);
	stackChipEls.forEach((chipEl, index) => {
		chipEl.classList.toggle("hidden", index >= visibleChips);
	});
}

export function renderChipStacks(playerList = []) {
	const chipLeader = playerList.reduce(
		(maxChips, player) => Math.max(maxChips, player.chips),
		0,
	);

	playerList.forEach((player) => {
		renderChipStack(player.stackChipEls, player.chips, chipLeader);
	});
}

export function renderCommunityCards(cardSlots, cardCodes = []) {
	cardSlots.forEach((slot, index) => {
		const cardCode = cardCodes[index];
		if (!cardCode) {
			slot.replaceChildren();
			return;
		}
		const card = document.createElement("img");
		card.src = `cards/${cardCode}.svg`;
		slot.replaceChildren(card);
	});
}

function getCardBackSrc() {
	return matchMedia("(prefers-color-scheme: dark)").matches ? "cards/1B-dark.svg" : "cards/1B.svg";
}

export function initCardBacks() {
	const colorScheme = matchMedia("(prefers-color-scheme: dark)");
	const updateCardBacks = () => {
		const backSrc = getCardBackSrc();
		document.querySelectorAll(".hole-cards :is(.card, .big)").forEach((cardEl) => {
			const src = cardEl.getAttribute("src");
			if (!src || src === "cards/1B.svg" || src === "cards/1B-dark.svg") {
				if (src !== backSrc) {
					cardEl.src = backSrc;
				}
			}
		});
	};

	updateCardBacks();
	colorScheme.addEventListener("change", updateCardBacks);
}

export function renderSeatCards(cardEls, cardCodes = []) {
	const backSrc = getCardBackSrc();
	cardEls.forEach((cardEl, index) => {
		const cardCode = cardCodes[index];
		const src = cardCode ? `cards/${cardCode}.svg` : backSrc;
		if (cardEl.getAttribute("src") !== src) {
			cardEl.src = src;
		}
	});
}

export function renderSeatPill(el, label, shouldShow = true) {
	if (!el) {
		return;
	}

	const show = shouldShow && !!label;
	el.textContent = show ? label : "";
	el.classList.toggle("hidden", !show);
}

export function renderSeatWinnerState(target, isWinner = false) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	seatEl.classList.toggle("winner", isWinner === true);
}

export function renderSeatActiveState(target, isActive = false) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	seatEl.classList.toggle("active", isActive === true);
}

export function renderSeatActiveStates(seatRefs = [], activeSeatIndex = null) {
	seatRefs.forEach((seatRef) => {
		renderSeatActiveState(
			seatRef,
			activeSeatIndex !== null && seatRef.playerSeatIndex === activeSeatIndex,
		);
	});
}

export function clearSeatActionVisualState(target, { preserveAllIn = false } = {}) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	seatEl.classList.remove("checked", "called", "raised");
	if (!preserveAllIn) {
		seatEl.classList.remove("allin");
	}
}

// Slots run clockwise from the upper left. Keep the local player at bottom center.
const tableSlots = {
	2: [4, 1],
	3: [4, 0, 2],
	4: [4, 5, 1, 3],
	5: [4, 5, 0, 2, 3],
	6: [4, 5, 0, 1, 2, 3],
};

export function getSeatSlot(seatIndex, seatCount, ownSeatIndex = 0) {
	return tableSlots[seatCount][(seatIndex - ownSeatIndex + seatCount) % seatCount];
}

export function renderSeatRotation(target, rotationDegrees = 0) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	// Keep full turns so the transition continues forward when passing 360 degrees.
	const rotation = Number.isFinite(rotationDegrees) ? rotationDegrees : 0;
	seatEl.dataset.rotation = `${rotation}`;
	seatEl.style.transform = `rotate(${rotation}deg)`;
}

export function renderSeatSetupState(
	target,
	{ visible = null, isBot = null, controlsVisible = null } = {},
) {
	const seatEl = getSeatEl(target);
	if (!seatEl) {
		return;
	}

	if (visible !== null) {
		seatEl.classList.toggle("hidden", visible !== true);
	}
	if (isBot !== null) {
		seatEl.classList.toggle("bot", isBot === true);
	}
	if (controlsVisible !== null) {
		const rotateEl = target?.rotateEl ?? seatEl.querySelector(".rotate");
		rotateEl?.classList.toggle("hidden", controlsVisible !== true);
	}
}

export function clearChipTransferAnimation(target) {
	cancelChipTransferTimer(target);
	if (target) {
		target.activeChipTransferId = null;
		target.activeChipTransferState = null;
	}
}

export function renderChipTransferAnimation(
	target,
	{ finalPot = 0, players = [], chipTransfer = null } = {},
) {
	const normalizedPlayers = Array.isArray(players)
		? players.filter((player) =>
			Number.isFinite(player?.seatIndex) &&
			Number.isFinite(player?.chips) &&
			player?.totalEl &&
			player?.stackChipEls
		)
		: [];
	const transfers = Array.isArray(chipTransfer?.transfers)
		? chipTransfer.transfers.filter((transfer) =>
			Number.isFinite(transfer?.seatIndex) &&
			Number.isFinite(transfer?.amount) &&
			Number.isFinite(transfer?.durationMs) &&
			Number.isFinite(transfer?.stepCount)
		)
		: [];

	if (
		!target ||
		!getPotEl(target) ||
		normalizedPlayers.length === 0 ||
		transfers.length === 0 ||
		!Number.isFinite(chipTransfer?.startedAt)
	) {
		clearChipTransferAnimation(target);
		return;
	}

	const normalizedChipTransfer = { ...chipTransfer, transfers };
	const transferId = chipTransfer.id ?? null;
	const isSameActiveTransfer = transferId !== null && target.activeChipTransferId === transferId;

	target.activeChipTransferId = transferId;
	target.activeChipTransferState = {
		finalPot,
		players: normalizedPlayers,
		chipTransfer: normalizedChipTransfer,
	};

	if (!isSameActiveTransfer) {
		cancelChipTransferTimer(target);
	} else if (target.chipTransferTimer) {
		const { isComplete } = renderDisplayedChipTransferState(
			target,
			finalPot,
			normalizedPlayers,
			normalizedChipTransfer,
			Date.now(),
		);
		if (isComplete) {
			cancelChipTransferTimer(target);
		}
		return;
	}

	function renderStep() {
		const activeState = target?.activeChipTransferState;
		if (!activeState) {
			clearChipTransferAnimation(target);
			return;
		}

		const now = Date.now();
		const { isComplete } = renderDisplayedChipTransferState(
			target,
			activeState.finalPot,
			activeState.players,
			activeState.chipTransfer,
			now,
		);
		if (isComplete) {
			cancelChipTransferTimer(target);
			return;
		}

		const nextUpdateAt = getNextChipTransferUpdateAt(activeState.chipTransfer, now);
		if (nextUpdateAt === null) {
			cancelChipTransferTimer(target);
			return;
		}

		target.chipTransferTimer = setTimeout(renderStep, Math.max(0, Math.ceil(nextUpdateAt - now)));
	}

	renderStep();
}

export function renderSeatBet(betEl, amount) {
	betEl.textContent = `${amount}`;
	betEl.classList.toggle("has-bet", amount > 0);
}

export function clearRenderedSeat(seatRef) {
	clearSeatActionLabel(seatRef, "");
	clearWinnerReaction(seatRef);
	renderSeatWinnerState(seatRef, false);
	seatRef.seatEl.classList.add("hidden");
	seatRef.seatEl.classList.remove(
		"active",
		"folded",
		"checked",
		"called",
		"raised",
		"allin",
		"action-label",
	);
	renderSeatCards(seatRef.cardEls, []);
	seatRef.nameEl.textContent = "";
	seatRef.totalEl.textContent = "0";
	renderSeatBet(seatRef.betEl, 0);
	seatRef.stackChipEls.forEach((chipEl) => chipEl.classList.add("hidden"));
	seatRef.dealerEl.classList.add("hidden");
	seatRef.smallBlindEl.classList.add("hidden");
	seatRef.bigBlindEl.classList.add("hidden");
	renderSeatPill(seatRef.handStrengthEl, "", false);
	renderSeatPill(seatRef.winProbabilityEl, "", false);
}

export function renderHostSeat(seatRef, seatState = {}) {
	if (!seatRef?.seatEl) {
		return;
	}

	seatRef.nameEl.textContent = seatState.name ?? "";
	renderChipAmount(seatRef.totalEl, seatState.chips ?? 0);
	renderSeatBet(seatRef.betEl, seatState.roundBet ?? 0);
	seatRef.dealerEl.classList.toggle("hidden", seatState.dealer !== true);
	seatRef.smallBlindEl.classList.toggle("hidden", seatState.smallBlind !== true);
	seatRef.bigBlindEl.classList.toggle("hidden", seatState.bigBlind !== true);
	renderSeatActiveState(seatRef, seatState.active === true);
	renderSeatCards(seatRef.cardEls, seatState.visibleCardCodes);
	renderSeatPill(seatRef.handStrengthEl, seatState.handStrengthLabel || "");
	renderSeatPill(seatRef.winProbabilityEl, seatState.winProbabilityLabel || "");
	renderSeatWinnerState(seatRef, seatState.winner === true);
	renderSeatResolvedAction(seatRef, {
		playerName: seatState.name ?? "",
		actionName: seatState.actionState?.name,
		labelUntil: seatState.actionState?.labelUntil,
		isFolded: seatState.folded === true,
	});
	seatRef.seatEl.classList.toggle("allin", seatState.allIn === true);

	if (seatState.winnerReaction?.emoji) {
		showWinnerReaction(seatRef, seatState.winnerReaction.emoji, seatState.winnerReaction.visibleUntil);
	} else {
		clearWinnerReaction(seatRef);
	}
}

export function renderProjectedSeat(
	seatRef,
	publicSeat,
	{ activeSeatIndex = null, ownSeatIndex = null, ownSeatView = null } = {},
) {
	const isOwnSeat = publicSeat.seatIndex === ownSeatIndex && ownSeatView;
	const holeCards = isOwnSeat ? ownSeatView.holeCards : publicSeat.publicHoleCards;
	const handStrengthLabel = isOwnSeat
		? ownSeatView.handStrengthLabel
		: publicSeat.handStrengthLabel;
	const showWinProbability = isOwnSeat
		? ownSeatView.showWinProbability === true
		: publicSeat.showWinProbability === true;
	const winProbability = isOwnSeat ? ownSeatView.winProbability : publicSeat.winProbability;

	seatRef.seatEl.classList.remove("hidden");
	seatRef.seatEl.classList.toggle("active", activeSeatIndex === publicSeat.seatIndex);
	seatRef.seatEl.classList.toggle("folded", publicSeat.folded === true);
	seatRef.seatEl.classList.toggle("allin", publicSeat.allIn === true);
	renderSeatWinnerState(seatRef, publicSeat.winner === true);
	seatRef.nameEl.textContent = publicSeat.name;
	renderChipAmount(seatRef.totalEl, publicSeat.chips);
	renderSeatBet(seatRef.betEl, publicSeat.roundBet);
	seatRef.dealerEl.classList.toggle("hidden", publicSeat.dealer !== true);
	seatRef.smallBlindEl.classList.toggle("hidden", publicSeat.smallBlind !== true);
	seatRef.bigBlindEl.classList.toggle("hidden", publicSeat.bigBlind !== true);
	renderSeatCards(seatRef.cardEls, holeCards);
	renderSeatPill(seatRef.handStrengthEl, handStrengthLabel);
	renderSeatPill(
		seatRef.winProbabilityEl,
		showWinProbability && typeof winProbability === "number"
			? `${Math.round(winProbability)}%`
			: "",
		showWinProbability,
	);
}
