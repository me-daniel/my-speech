import type { Item } from "@/lib/types";
import { TranslateButton } from "./TranslateButton";

export function RegionTag({ item }: { item: Item }) {
  if (item.understand_only && item.region !== "CO") {
    return (
      <div className="flex justify-center text-sm">
        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
          🇲🇽 Mexican expression – to understand, no need to say it
        </span>
      </div>
    );
  }
  if (item.region !== "CO") return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
        🇨🇴 Colombian
      </span>
      {item.mx_equivalent && (
        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
          🇲🇽 in Mexico: {item.mx_equivalent}
        </span>
      )}
    </div>
  );
}

export function ItemDetails({ item }: { item: Item }) {
  return (
    <div className="space-y-2 text-center">
      {item.example_es && (
        <>
          <p className="italic text-muted">“{item.example_es}”</p>
          <TranslateButton key={item.example_es} text={item.example_es} />
        </>
      )}
      {item.notes && <p className="text-sm text-muted">💡 {item.notes}</p>}
    </div>
  );
}
