import { t } from "./lib/language.ts";
import type { Whereabouts } from "./lib/people.ts";
import { Avatar } from "./ui/Avatar.tsx";

const CHIP = "flex size-full min-h-12 items-center gap-2.5 rounded-full bg-card py-1.5 pr-4 pl-1.5 text-left";

/** Who is at home, and where. */
export function People({ all, onSpace }: { all: Whereabouts[]; onSpace: (space: string) => void }) {
  if (!all.length) return null;
  return (
    <section aria-label={t("people")} className="mb-5">
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {all.map(({ person, space, text }) => {
          const content = (
            <>
              <Avatar
                id={person.id}
                name={person.name}
                className={`size-9 text-sm ${person.home ? "" : "opacity-50"}`}
              />
              <span className="grid min-w-0 leading-tight wrap-anywhere">
                <b className="text-sm font-medium">{person.name}</b>
                <span className="text-[13px] text-muted">{text}</span>
              </span>
            </>
          );
          return (
            <li key={person.id}>
              {space ? (
                <button type="button" className={CHIP} onClick={() => onSpace(space)}>
                  {content}
                </button>
              ) : (
                <div className={CHIP}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
