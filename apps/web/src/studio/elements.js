// Text here includes user-supplied piece titles. Never interpret it as markup.
/** @param {any} [text] */
export function node(tag, parent, text = "", className = "") {
  const el = document.createElement(tag);
  el.textContent = String(text ?? "");
  el.className = className;
  parent.append(el);
  return el;
}

export function action(parent, label, run, style = "") {
  const button = /** @type {HTMLButtonElement} */ (node("button",parent,label,style));
  button.type = "button";
  button.onclick = () => run();
  return button;
}

export const rangeName = (a,b) => a === b ? "Такт " + (a+1) : "Такты " + (a+1) + "–" + (b+1);
export const hands = {both:"Обе руки",left:"Левая",right:"Правая"};
