"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

const TONE = {
  DELIVERED: "good",
  FUNDS_RELEASED: "good",
  FAILED: "critical",
  RESULT_REJECTED: "critical",
  ERROR: "critical",
  IN_TRANSIT: "info",
  PENDING: "warn",
  SKIPPED: "warn",
};

function formatTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

export function AdminPanel({ vouchers, jobs, onDone }) {
  const [voucherId, setVoucherId] = useState("");
  const [delivered, setDelivered] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState({ voucherId: "", items: [], loading: false, error: null });

  const abortRef = useRef(null);
  const awaiting = vouchers.filter((v) => v.stateLabel === "AwaitingDelivery");
  const selected = jobs?.[voucherId];

  const loadHistory = useCallback(async (id) => {
    abortRef.current?.abort();

    if (!id) {
      setHistory({ voucherId: "", items: [], loading: false, error: null });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setHistory({ voucherId: id, items: [], loading: true, error: null });

    try {
      const res = await fetch(`${API_URL}/delivery-history/${encodeURIComponent(id)}`, {
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Failed to load history (${res.status})`);
      }
      if (!Array.isArray(data?.history)) {
        throw new Error("Invalid delivery history response");
      }
      if (!controller.signal.aborted) {
        setHistory({ voucherId: id, items: data.history, loading: false, error: null });
      }
    } catch (err) {
      if (err.name === "AbortError" || controller.signal.aborted) return;
      setHistory({ voucherId: id, items: [], loading: false, error: err.message });
    }
  }, []);

  useEffect(() => {
    loadHistory(voucherId);
    return () => abortRef.current?.abort();
  }, [voucherId, loadHistory]);

  const onSelectVoucher = (e) => {
    setVoucherId(e.target.value);
    setResult(null);
  };

  const submit = async (status) => {
    if (!voucherId) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`${API_URL}/verify-delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voucherId,
          status,
          delivered: status === "DELIVERED" ? delivered : undefined,
        }),
      });
      const data = await res.json();
      setResult({ ok: res.ok, data });
      loadHistory(voucherId);
      if (res.ok && status === "DELIVERED") {
        setDelivered("");
        onDone?.();
      }
    } catch (err) {
      setResult({ ok: false, data: { error: err.message } });
    } finally {
      setLoading(false);
    }
  };

  const currentHistory =
    history.voucherId === voucherId
      ? history
      : { items: [], loading: Boolean(voucherId), error: null };

  return (
    <div className="panel offer-form">
      <h2 className="panel__title">Result check</h2>
      <p className="panel__lede">
        Admin decides. A matching result releases escrow to the provider. A mismatch or a rejection leaves the funds locked.
      </p>

      <label className="field">
        <span className="field__label">Job in escrow</span>
        <select value={voucherId} onChange={onSelectVoucher} className="field__input">
          <option value="">Select a job</option>
          {awaiting.map((v) => (
            <option key={v.id.toString()} value={v.id.toString()}>
              {jobs?.[v.id.toString()]?.title || "Compute job"} · Job {v.id.toString()}
            </option>
          ))}
        </select>
      </label>

      {selected && (
        <p className="form-note">
          Committed output for this job is known to the verifier. Paste the delivered result below.
        </p>
      )}

      <label className="field">
        <span className="field__label">Delivered result</span>
        <textarea
          placeholder="Paste the provider's output"
          value={delivered}
          onChange={(e) => setDelivered(e.target.value)}
          className="field__input field__input--mono"
        />
      </label>

      <div className="admin-row">
        <button
          onClick={() => submit("DELIVERED")}
          disabled={!voucherId || !delivered.trim() || loading}
          className="btn btn--success"
        >
          {loading ? "Checking…" : "Verify and release"}
        </button>

        <button onClick={() => submit("FAILED")} disabled={!voucherId || loading} className="btn btn--danger">
          Reject result
        </button>
      </div>

      {awaiting.length === 0 && <p className="form-note">No jobs are waiting on a result.</p>}

      {result && (
        <pre className={`result-log ${result.ok ? "result-log--ok" : "result-log--error"}`}>
          {JSON.stringify(result.data, null, 2)}
        </pre>
      )}

      <section className="history-section">
        <div className="history-section__head">
          <h3 className="history-section__title">Delivery history</h3>
          {voucherId && !currentHistory.loading && (
            <button type="button" onClick={() => loadHistory(voucherId)} className="link-btn">
              Refresh
            </button>
          )}
        </div>

        {!voucherId ? (
          <p className="form-note">Select a job to inspect its delivery attempts.</p>
        ) : currentHistory.loading ? (
          <p className="form-note">Loading delivery history…</p>
        ) : currentHistory.error ? (
          <div className="history-error" role="alert">
            <p className="form-error">{currentHistory.error}</p>
            <button type="button" onClick={() => loadHistory(voucherId)} className="link-btn">
              Retry
            </button>
          </div>
        ) : currentHistory.items.length === 0 ? (
          <p className="form-note">No delivery attempts recorded for this job yet.</p>
        ) : (
          <ul className="history-list">
            {[...currentHistory.items].reverse().map((entry, idx) => {
              const reason = entry.reason || entry.error;
              const timestamp = entry.receivedAt || entry.timestamp;
              return (
                <li key={`${timestamp || "entry"}-${entry.action || ""}-${idx}`} className="history-item">
                  <div className="history-item__head">
                    <div className="history-item__badges">
                      {entry.status && (
                        <span className={`status-pill tone-${TONE[entry.status] || "muted"}`}>
                          {entry.status}
                        </span>
                      )}
                      {entry.action && (
                        <span className={`status-pill tone-${TONE[entry.action] || "muted"}`}>
                          {entry.action}
                        </span>
                      )}
                    </div>
                    <time className="history-item__time" dateTime={timestamp || undefined}>
                      {formatTime(timestamp)}
                    </time>
                  </div>

                  {(reason || entry.txHash) && (
                    <dl className="history-item__meta">
                      {reason && (
                        <div className="history-item__row">
                          <dt>Reason</dt>
                          <dd>{reason}</dd>
                        </div>
                      )}
                      {entry.txHash && (
                        <div className="history-item__row">
                          <dt>Tx hash</dt>
                          <dd className="history-item__mono">{entry.txHash}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
