"use client";

import { useEffect, useState, type FormEvent } from "react";
import { describeError, AppError } from "@/lib/errors";
import { getRecentUsernames } from "@/lib/storage/preferences";
import { useOpenUser } from "./useOpenUser";

/** The big "type a Last.fm username" field used on the homepage and in the user switcher. */
export function UsernameSearch({ large = false, autoFocus = false, placeholder = "Last.fm username" }: { large?: boolean; autoFocus?: boolean; placeholder?: string }) {
  const openUser = useOpenUser();
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => setRecent(getRecentUsernames()), []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = value.trim().replace(/^https?:\/\/(www\.)?last\.fm\/user\//i, "").replace(/\/.*$/, "");
    if (!openUser(name)) setProblem(describeError(new AppError("invalid_username")).message);
    else setProblem(null);
  }

  return (
    <div>
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row" noValidate>
        <label className="sr-only" htmlFor={large ? "username-main" : "username-switch"}>
          Last.fm username
        </label>
        <input
          id={large ? "username-main" : "username-switch"}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setProblem(null);
          }}
          autoFocus={autoFocus}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "username-problem" : undefined}
          className={`input ${large ? "!border-ink !px-4 !py-4 !text-xl sm:flex-1" : ""}`}
        />
        <button type="submit" className={`btn btn-primary ${large ? "!px-8 !py-4 !text-lg" : ""}`}>
          Import history
        </button>
      </form>
      {problem && (
        <p id="username-problem" role="alert" className="mt-2 text-sm text-rose">
          {problem}
        </p>
      )}
      {recent.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
          Recent:
          {recent.map((name) => (
            <button key={name} type="button" className="rounded border border-line bg-surface px-2 py-0.5 text-ink hover:bg-wash" onClick={() => openUser(name)}>
              {name}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}
