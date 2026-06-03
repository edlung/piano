export function notesForHandMode(arrangement, handMode) {
  if (!arrangement) {
    return [];
  }
  if (handMode === "right") {
    return arrangement.rightHand;
  }
  if (handMode === "left") {
    return arrangement.leftHand;
  }
  return [...arrangement.rightHand, ...arrangement.leftHand];
}

export function handModeLabel(handMode) {
  if (handMode === "right") {
    return "Right hand";
  }
  if (handMode === "left") {
    return "Left hand";
  }
  return "Both hands";
}

