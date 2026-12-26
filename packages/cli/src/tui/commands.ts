import { Input, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";
import type { ProviderSelection } from "@tutor/llms";
import { loadCatalog } from "../catalog";
import { saveChatSelection, savedProfile } from "../setup";
import { style } from "./theme";

type Catalog = Awaited<ReturnType<typeof loadCatalog>>;
type Options = {
  prompt: string;
  home?: boolean;
  current: () => ProviderSelection | null;
  disabled: () => boolean;
  refresh: () => void;
  change: (provider: ProviderSelection, note: string) => void;
  note: (text: string) => void;
  submit: (value: string) => void;
  load?: typeof loadCatalog;
  save?: typeof saveChatSelection;
  lookup?: typeof savedProfile;
};

export class CommandInput extends Input {
  private catalog?: Catalog;
  private loading?: Promise<void>;
  private index = 0;
  private secret?: Input;
  private target?: ProviderSelection;

  constructor(private readonly opts: Options) {
    super({ prompt: opts.prompt, placeholder: opts.home ? "Type / for commands, or /new <course name>" : "",
      placeholderStyle: style.dim });
    this.onSubmit = value => {
      if (this.disabledCommand(value)) return;
      if (/^\/(provider|model)(?:\s|$)/.test(value)) {
        this.setValue(value.trim() + " ");
        this.prepare();
        if (value.trim().includes(" ")) this.accept(value.trim());
        opts.refresh();
      } else opts.submit(value);
    };
  }

  private disabledCommand(value: string) {
    if (!this.opts.disabled()) return false;
    if (/^\/(provider|model)(?:\s|$)/.test(value)) {
      this.setValue("");
      this.opts.note("Finish or stop the current task before switching models.");
      return true;
    }
    return false;
  }

  get enteringKey() { return !!this.secret; }

  private prepare() {
    if (this.catalog || this.loading || !/^\/(provider|model)\s/.test(this.getValue())) return;
    this.loading = (this.opts.load ?? loadCatalog)(false, message => this.opts.note(message)).then(catalog => {
      this.catalog = catalog;
    }).catch(() => this.opts.note("Cannot load the model catalog.")).finally(() => {
      this.loading = undefined;
      this.opts.refresh();
    });
  }

  private matches(): string[] {
    const value = this.getValue();
    if (!value.startsWith("/") || this.opts.disabled()) return [];
    const commands = this.opts.home ? ["/provider", "/model", "/new", "/resume", "/list", "/help"] :
      ["/provider", "/model", "/tree", "/mic"];
    const match = /^\/(provider|model)\s+(.*)$/.exec(value);
    if (!match) return commands.filter(c => c.startsWith(value));
    if (!this.catalog) return [];
    const current = this.opts.current();
    const items = match[1] === "provider" ? Object.keys(this.catalog).sort() :
      current && Object.hasOwn(this.catalog, current.label) ? this.catalog[current.label].models : [];
    const query = match[2].trim().toLowerCase();
    const filtered = items.filter(id => id.toLowerCase().includes(query));
    const rank = (id: string) => id.toLowerCase() === query ? 2 : Number(id.toLowerCase().startsWith(query));
    return filtered.sort((a, b) => rank(b) - rank(a));
  }

  private accept(value: string) {
    if (!this.catalog) {
      const original = this.getValue();
      void this.loading?.then(() => {
        if (this.catalog && this.getValue() === original && !this.opts.disabled()) {
          this.accept(value);
          this.opts.refresh();
        }
      });
      return;
    }
    const [command, id] = value.split(/\s+/, 2);
    const current = this.opts.current();
    if (command === "/model") {
      if (!current || !Object.hasOwn(this.catalog, current.label) ||
        !this.catalog[current.label].models.includes(id)) return;
      this.apply({ ...current, modelId: id }, false);
      return;
    }
    if (!Object.hasOwn(this.catalog, id)) return;
    const { baseUrl, models } = this.catalog[id];
    const next: ProviderSelection = { label: id, baseUrl, modelId: models[0],
      provider: id === "ollama" ? "ollama" : "openai" };
    this.setValue("");
    try {
      const profile = (this.opts.lookup ?? savedProfile)(id, baseUrl);
      if (profile?.model && (id === "ollama" || models.includes(profile.model))) {
        next.modelId = profile.model;
      }
      if (id === "ollama") return this.apply(next, true);
      if (profile?.apiKey) return this.apply({ ...next, apiKey: profile.apiKey }, true);
    } catch {
      this.opts.note("Cannot read saved providers. Check your Lyceum config file.");
      return;
    }
    // A separate input keeps pasted credentials out of the command line's undo history.
    this.target = next;
    const secret = new Input();
    this.secret = secret;
    secret.onEscape = () => {
      this.secret = this.target = undefined;
      this.opts.refresh();
    };
    secret.onSubmit = key => {
      if (!key.trim()) return;
      this.secret = this.target = undefined;
      this.apply({ ...next, apiKey: key.trim() }, true);
    };
  }

  private apply(p: ProviderSelection, connecting: boolean) {
    this.setValue("");
    this.index = 0;
    try {
      const saved = (this.opts.save ?? saveChatSelection)(p, connecting);
      this.opts.change(p, `Active · ${p.label} · ${p.modelId}${saved ? "" : " (this session only)"}`);
    } catch {
      this.opts.note("Could not switch provider. Check your Lyceum config permissions.");
    }
    this.opts.refresh();
  }

  override handleInput(data: string) {
    if (this.secret) return this.secret.handleInput(data);
    const value = this.getValue();
    const items = this.matches();
    const picker = /^\/(provider|model)\s/.test(value) && !this.opts.disabled();
    if ((picker || items.length) && matchesKey(data, "escape")) {
      this.setValue("");
      this.index = 0;
      return;
    }
    if (items.length && (matchesKey(data, "up") || matchesKey(data, "down"))) {
      this.index = (this.index + (matchesKey(data, "up") ? -1 : 1) + items.length) % items.length;
      return;
    }
    const enter = matchesKey(data, "enter");
    if (items.length && (enter || matchesKey(data, "tab"))) {
      const item = items[this.index] ?? items[0];
      this.index = 0;
      if (picker) {
        const selection = value.split(/\s/)[0] + " " + item;
        if (enter) this.accept(selection);
        else this.setValue(selection);
      } else if (enter && ["/list", "/help", "/tree", "/mic"].includes(item)) {
        this.onSubmit?.(item);
      } else {
        this.setValue(item + (["/provider", "/model", "/new"].includes(item) ? " " : ""));
        this.prepare();
      }
      return;
    }
    if (picker && enter) {
      if (this.loading && value.trim().includes(" ")) this.accept(value.trim());
      return;
    }
    super.handleInput(data);
    this.index = 0;
    this.prepare();
  }

  override render(width: number): string[] {
    const fit = (s: string) => truncateToWidth(s, width);
    if (this.secret && this.target) return [
      fit(`${this.target.label} · ${this.target.modelId} · ${this.target.baseUrl}`),
      fit("API key (hidden) · Enter save · Esc cancel"),
      fit("❯ " + "•".repeat(Math.min(24, this.secret.getValue().length))),
    ];
    const rows = super.render(width);
    if (this.opts.disabled()) return rows;
    const items = this.matches();
    const picker = /^\/(provider|model)\s/.test(this.getValue());
    if (!items.length && !picker) return rows;
    const active = this.opts.current();
    const hints = picker ? [fit(style.dim(active ? `Active · ${active.label} · ${active.modelId}` : "Use /provider to connect"))] : [];
    if (!items.length) hints.push(fit(this.loading ? "Loading catalog…" : "No matching entries"));
    const start = Math.max(0, this.index - 4);
    for (const [i, item] of items.slice(start, start + 5).entries()) {
      hints.push(fit(i + start === this.index ? style.cyan("  ❯ " + item) : "    " + item));
    }
    hints.push(fit(style.dim("↑↓ select · Tab complete · Enter choose · Esc cancel")));
    return [...hints, ...rows];
  }
}
