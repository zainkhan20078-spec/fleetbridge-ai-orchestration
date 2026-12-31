import type { Option } from "@/components/shell/command-options";

const GROUPS = ["Go to", "Actions", "Drafts waiting"] as const;

export function CommandGroups({
  options,
  current,
  onHighlight,
  onChoose,
}: {
  options: Option[];
  current: Option | undefined;
  onHighlight: (option: Option) => void;
  onChoose: (option: Option) => void;
}) {
  return (
    <div id="command-list" role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-2">
      {GROUPS.map((group) => {
        const members = options.filter((option) => option.group === group);
        if (members.length === 0) return null;
        return (
          <div key={group} role="group" aria-labelledby={`command-group-${group.replaceAll(" ", "-")}`}>
            <div
              id={`command-group-${group.replaceAll(" ", "-")}`}
              className="px-3 pb-1 pt-2 text-[13px] font-semibold text-slate"
              role="presentation"
            >
              {group}
            </div>
            {members.map((option) => {
              const selected = option === current;
              return (
                <div
                  key={option.id}
                  id={`command-${option.id}`}
                  role="option"
                  aria-selected={selected}
                  className={`flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-3 py-2 ${selected ? "bg-coach text-white" : ""}`}
                  onMouseMove={() => onHighlight(option)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onChoose(option)}
                >
                  <span className="min-w-0 font-semibold">{option.label}</span>
                  {option.detail ? (
                    <span className={`min-w-0 text-right text-sm ${selected ? "text-white" : "text-slate"}`}>
                      {option.detail}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
