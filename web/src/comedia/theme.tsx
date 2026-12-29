const worn = (): string => document.documentElement.dataset.theme ?? "registro";

export function Theme() {
  const to = worn() === "tree" ? "registro" : "tree";
  const change = () => {
    const url = new URL(window.location.href);
    if (to === "tree") url.searchParams.set("theme", to);
    else url.searchParams.delete("theme");
    window.location.assign(url.href);
    window.location.reload();
  };
  return (
    <button type="button" className="com-btn" onClick={change}>
      {to === "tree" ? "Green" : "Dark red"}
    </button>
  );
}
