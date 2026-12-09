"use client";

import { useMemo, useState } from "react";
import type { FeaturedCandidate } from "@/lib/services/admin";
import { formatEventDate } from "@/lib/utils/format";

interface PreviewItem {
  id: string;
  title: string;
  priority: number;
  duration: number;
  startDate: string;
}

/**
 * Interface prototype. Every control below changes local state only: nothing is
 * written to the database, so scheduling, duration and priority are previews.
 */
export function FeaturedPrototype({ candidates }: { candidates: FeaturedCandidate[] }) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(candidates[0]?.id ?? "");
  const [duration, setDuration] = useState("14");
  const [startDate, setStartDate] = useState("");
  const [priority, setPriority] = useState("1");
  const [items, setItems] = useState<PreviewItem[]>([]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return candidates.slice(0, 8);
    return candidates
      .filter((event) => event.title.toLowerCase().includes(term) || (event.city ?? "").toLowerCase().includes(term))
      .slice(0, 8);
  }, [candidates, query]);

  const selected = candidates.find((event) => event.id === selectedId) ?? null;
  const ordered = [...items].sort((a, b) => a.priority - b.priority);

  return (
    <section className="admin-card">
      <div className="proto-banner" style={{ marginBottom: 14 }}>
        <div>
          <b>Prototype — nothing on this panel is saved</b>
          Scheduling, placement duration and priority are interface previews for a later release. The live carousel is
          managed in the section below, which does save.
        </div>
      </div>

      <div className="filters" style={{ marginBottom: 14 }}>
        <label>
          Find an event
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title or city" />
        </label>
        <label>
          Event
          <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            {filtered.length === 0 ? <option value="">No match</option> : null}
            {filtered.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
                {event.city ? ` · ${event.city}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Duration (days)
          <select value={duration} onChange={(event) => setDuration(event.target.value)}>
            <option value="7">7 days</option>
            <option value="14">14 days</option>
            <option value="30">30 days</option>
          </select>
        </label>
        <label>
          Start date
          <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </label>
        <label>
          Priority
          <select value={priority} onChange={(event) => setPriority(event.target.value)}>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={String(value)}>
                {value === 1 ? "1 — first slot" : String(value)}
              </option>
            ))}
          </select>
        </label>
        <div className="filters-actions">
          <button
            type="button"
            onClick={() => {
              if (!selected) return;
              setItems((current) => [
                ...current.filter((item) => item.id !== selected.id),
                {
                  id: selected.id,
                  title: selected.title,
                  priority: Number(priority),
                  duration: Number(duration),
                  startDate,
                },
              ]);
            }}
          >
            Add to preview
          </button>
        </div>
      </div>

      <div className="admin-split">
        <div>
          <div className="admin-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 style={{ fontSize: 14 }}>Preview queue</h2>
              <p>{items.length === 0 ? "Nothing queued." : `${items.length} ${items.length === 1 ? "event" : "events"} in this preview.`}</p>
            </div>
          </div>
          {ordered.length === 0 ? (
            <p className="admin-note">Add an event to see how the carousel would order it.</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl compact">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th>Event</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((item) => (
                    <tr key={item.id}>
                      <td className="admin-count">{item.priority}</td>
                      <td>
                        <span className="tbl-title">{item.title}</span>
                        <span className="tbl-sub">
                          {item.startDate ? `Starts ${item.startDate}` : "Not scheduled"} · {item.duration} days
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn"
                          onClick={() => setItems((current) => current.filter((row) => row.id !== item.id))}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h2 style={{ fontSize: 14, marginBottom: 8 }}>Carousel preview</h2>
          {selected ? (
            <div
              className="card"
              style={{
                background: "linear-gradient(135deg, #6a47f5, #ff4fa3)",
                color: "#fff",
                minHeight: 150,
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
              }}
            >
              <span className="badge" style={{ alignSelf: "flex-start", background: "rgba(255,255,255,0.22)", color: "#fff" }}>
                Featured
              </span>
              <b style={{ fontSize: 18, marginTop: 10 }}>{selected.title}</b>
              <small style={{ opacity: 0.9 }}>
                {selected.city ?? "City not set"} · {formatEventDate(selected.startsAt)}
              </small>
            </div>
          ) : (
            <p className="admin-note">Pick a published event to preview its card.</p>
          )}
          <p className="admin-note" style={{ marginTop: 10 }}>
            This card uses the same gradient, badge and type scale as the home carousel. It is rendered from the
            selection above and is not stored.
          </p>
        </div>
      </div>
    </section>
  );
}
