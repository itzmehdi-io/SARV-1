import * as React from "react";
import { useNavigate } from "react-router";
import {
  CommandPalette,
  type CommandPaletteItem,
} from "~/components/dui/command-palette";
import { Icon, type IconName } from "~/components/icons";

type Entry = {
  to: string;
  label: string;
  icon: IconName;
  description?: string;
};

/**
 * Global Ctrl/Cmd+K palette for the admin portal. Rendered once by the admin
 * layout, so it is available on every admin page: the shortcut toggles it, a
 * click on the backdrop or Esc closes it, and each row navigates with the
 * router so the app never reloads.
 */
export function AdminCommandPalette({
  pages,
  actions = [],
}: {
  pages: Entry[];
  actions?: Entry[];
}) {
  const [open, setOpen] = React.useState(false);
  const navigate = useNavigate();

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close on every selection; rows carry their own navigation.
  const close = React.useCallback(() => setOpen(false), []);

  const toItems = (entries: Entry[], group: string): CommandPaletteItem[] =>
    entries.map((entry) => ({
      label: entry.label,
      description: entry.description,
      group,
      icon: <Icon name={entry.icon} className="h-4 w-4" />,
      onSelect: () => {
        setOpen(false);
        navigate(entry.to);
      },
    }));

  const items = [
    ...toItems(pages, "صفحات"),
    ...(actions.length ? toItems(actions, "عملیات") : []),
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 end-5 z-40 inline-flex h-10 items-center gap-2 rounded-full border border-border bg-background/95 px-4 text-[11px] font-bold text-foreground shadow-lg backdrop-blur transition hover:border-primary/40 hover:text-primary"
      >
        <Icon name="search" className="h-4 w-4" />
        جستجوی سریع
        <kbd className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-black text-muted-foreground">
          Ctrl K
        </kbd>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="جستجوی سریع"
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]"
        >
          <button
            type="button"
            aria-label="بستن"
            onClick={close}
            className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
            <CommandPalette
              autoFocus
              hints
              label="جستجوی صفحه"
              items={items}
              onEscape={close}
              onSelect={close}
              messages={{
                placeholder: "جستجو کنید…",
                empty: (query) => `چیزی با «${query}» پیدا نشد`,
                emptyPage: "اینجا چیزی نیست",
                back: (title) => `بازگشت از ${title}`,
                move: "جابه‌جایی",
                open: "باز کردن",
                goBack: "بازگشت",
                run: "اجرا",
              }}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
