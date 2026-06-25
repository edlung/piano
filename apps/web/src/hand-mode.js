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
    return "Правая рука";
  }
  if (handMode === "left") {
    return "Левая рука";
  }
  return "Обе руки";
}

