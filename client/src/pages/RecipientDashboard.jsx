import { useEffect, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import api from "../api/axios";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";

export default function RecipientDashboard({ mode = "browse" }) {
  const { user } = useAuth();
  const [donations, setDonations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [filters, setFilters] = useState({ q: "", foodCategory: "" });
  const [selected, setSelected] = useState(null);
  const [quantity, setQuantity] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadBrowse = async () => {
    setLoading(true);
    setError("");
    try {
      const params = { limit: 100 };
      if (filters.q) params.q = filters.q;
      if (filters.foodCategory) params.foodCategory = filters.foodCategory;
      const response = await api.get("/donations", { params });
      setDonations(response.data.donations);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load donations.");
    } finally {
      setLoading(false);
    }
  };

  const loadRequests = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/requests/my");
      setRequests(response.data.requests);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load requests.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === "history") loadRequests();
    else loadBrowse();
  }, [mode]);

  const submitRequest = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/requests", { donationId: selected._id, requestedQuantity: Number(quantity) });
      setSelected(null);
      setQuantity("");
      setNotice("Food request submitted.");
      await loadBrowse();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to submit request.");
    }
  };

  const cancelRequest = async (request) => {
    if (!window.confirm("Cancel this food request?")) return;
    try {
      await api.patch(`/requests/${request._id}/cancel`);
      setNotice("Request cancelled.");
      await loadRequests();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to cancel request.");
    }
  };

  if (mode === "history") {
    return (
      <div className="dashboard-page">
        <div className="page-heading"><div><p className="eyebrow">Recipient</p><h1>My requests</h1></div><button className="button button-secondary button-small" type="button" onClick={loadRequests} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
        {notice && <div className="alert alert-success">{notice}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        {loading ? <div className="app-loading compact">Loading requests...</div> : requests.length === 0 ? (
          <div className="empty-state"><strong>No requests yet</strong><span>Browse available donations to submit a request.</span></div>
        ) : (
          <div className="card-list">
            {requests.map((request) => (
              <article className="data-card" key={request._id}>
                <div className="card-top"><div><p className="card-kicker">Request</p><h2>{request.donation?.title || "Donation"}</h2></div><StatusBadge status={request.status} /></div>
                <div className="data-grid">
                  <span><small>Requested</small><strong>{request.requestedQuantity} {request.donation?.unit || "units"}</strong></span>
                  <span><small>Allocation held</small><strong>{request.allocationHeld ? "Yes" : "No"}</strong></span>
                  <span><small>Updated</small><strong>{new Date(request.updatedAt).toLocaleString()}</strong></span>
                </div>
                {request.donation?.pickupAddress && (request.status === "ACCEPTED" || request.status === "COLLECTED") && (
                  <p className="pickup-address"><strong>Pickup:</strong> {request.donation.pickupAddress}</p>
                )}
                {["PENDING", "ACCEPTED"].includes(request.status) && <div className="card-actions"><button className="button button-danger button-small" type="button" onClick={() => cancelRequest(request)}>Cancel request</button></div>}
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="dashboard-page">
      <div className="page-heading"><div><p className="eyebrow">Recipient</p><h1>Available food</h1></div><button className="button button-secondary button-small" type="button" onClick={loadBrowse} disabled={loading}><RefreshCw size={15} /> Refresh</button></div>
      {user?.role === "RECIPIENT" && user.isVerified === true ? (
        <div className="alert alert-success">Your recipient account is approved. You can submit food requests.</div>
      ) : user?.role === "RECIPIENT" && user.verificationStatus === "REJECTED" ? (
        <div className="alert alert-error">Recipient verification was rejected. You cannot submit requests.</div>
      ) : user?.role === "RECIPIENT" ? (
        <div className="alert alert-error">Your recipient account is pending admin approval. You cannot submit requests yet.</div>
      ) : null}
      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="search-panel">
        <label><span>Search</span><div className="search-input"><Search size={17} /><input value={filters.q} placeholder="Title or description" onChange={(event) => setFilters({ ...filters, q: event.target.value })} /></div></label>
        <label><span>Category</span><input value={filters.foodCategory} placeholder="e.g. Bakery" onChange={(event) => setFilters({ ...filters, foodCategory: event.target.value })} /></label>
        <button className="button button-primary" type="button" onClick={loadBrowse}>Apply filters</button>
      </div>

      {loading ? <div className="app-loading compact">Loading available donations...</div> : donations.length === 0 ? (
        <div className="empty-state"><strong>No available donations</strong><span>Try changing your search or return later.</span></div>
      ) : (
        <div className="card-list">
          {donations.map((donation) => (
            <article className="data-card" key={donation._id}>
              <div className="card-top"><div><p className="card-kicker">{donation.foodCategory}</p><h2>{donation.title}</h2></div><StatusBadge status={donation.status} /></div>
              {donation.imageUrl && <img className="donation-image" src={donation.imageUrl} alt="" />}
              <p className="card-description">{donation.description}</p>
              <div className="data-grid">
                <span><small>Available</small><strong>{Math.max(0, donation.quantity - (donation.allocatedQuantity || 0))} {donation.unit}</strong></span>
                <span><small>Expires</small><strong>{new Date(donation.expiryDate).toLocaleString()}</strong></span>
              </div>
              <div className="card-actions"><button className="button button-primary button-small" type="button" disabled={user?.isVerified !== true} onClick={() => { setSelected(donation); setQuantity(""); }}>Request food</button></div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="request-title">
            <p className="eyebrow">Food request</p><h2 id="request-title">{selected.title}</h2>
            <p className="muted">Available: {Math.max(0, selected.quantity - (selected.allocatedQuantity || 0))} {selected.unit}</p>
            <form className="form" onSubmit={submitRequest}>
              <label>Requested quantity<input type="number" min="0.01" step="0.01" max={Math.max(0, selected.quantity - (selected.allocatedQuantity || 0))} value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label>
              <div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setSelected(null)}>Cancel</button><button className="button button-primary" type="submit">Submit request</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
