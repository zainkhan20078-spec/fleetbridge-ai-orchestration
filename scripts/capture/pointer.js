// Runs in the page. Screen recordings have no mouse pointer, so draw one, with a ring on each click.
(() => {
  const overlay = (css) => {
    const node = document.createElement("div");
    node.setAttribute("popover", "manual");
    node.setAttribute("aria-hidden", "true");
    node.style.cssText = `position:fixed;inset:auto;margin:0;padding:0;pointer-events:none;border-radius:50%;overflow:visible;${css}`;
    document.documentElement.appendChild(node);
    return node;
  };

  // A modal dialog joins the top layer above earlier popovers, so rejoin it on every use.
  const raise = (node) => {
    if (node.matches(":popover-open")) node.hidePopover();
    node.showPopover();
  };

  let dot;
  const place = (x, y) => {
    dot ??= overlay("width:18px;height:18px;background:rgba(18,33,29,.8);border:2px solid #fff;");
    dot.style.left = `${x - 11}px`;
    dot.style.top = `${y - 11}px`;
    raise(dot);
    window.sessionStorage.setItem("capture-pointer", JSON.stringify([x, y]));
  };

  window.addEventListener("mousemove", (event) => place(event.clientX, event.clientY), true);
  window.addEventListener(
    "mousedown",
    (event) => {
      const ring = overlay("width:44px;height:44px;background:transparent;border:4px solid #f5b82e;");
      ring.style.left = `${event.clientX - 26}px`;
      ring.style.top = `${event.clientY - 26}px`;
      raise(ring);
      ring.animate([{ transform: "scale(.3)", opacity: 1 }, { transform: "scale(1)", opacity: 0 }], {
        duration: 550,
        easing: "ease-out",
        fill: "forwards",
      });
      window.setTimeout(() => ring.remove(), 600);
      if (dot) raise(dot);
    },
    true,
  );

  window.addEventListener("DOMContentLoaded", () => {
    const last = window.sessionStorage.getItem("capture-pointer");
    if (last) place(...JSON.parse(last));
  });
})();
