import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import api from "../api/axios";
import StatusBadge from "../components/StatusBadge";

const emptyForm = {
  title: "", description: "", foodCategory: "", quantity: "", unit: "",
  expiryDate: "", pickupAddress: "", imageUrl: "",
};

function toInputDate(value) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export default function DonorDashboard() {
  const [donations, setDonations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [requests, setRequests] = useState({});

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/donations/mine", { params: { limit: 100 } });
      setDonations(response.data.donations);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load donations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setError(""); };
  const openEdit = (donation) => {
    setEditing(donation);
    setForm({
      title: donation.title, description: donation.description,
      foodCategory: donation.foodCategory, quantity: donation.quantity,
      unit: donation.unit, expiryDate: toInputDate(donation.expiryDate),
      pickupAddress: donation.pickupAddress || "", imageUrl: donation.imageUrl || "",
    });
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const payload = { ...form, quantity: Number(form.quantity), expiryDate: new Date(form.expiryDate).toISOString() };
    if (!payload.imageUrl) delete payload.imageUrl;

    try {
      if (editing) {
        await api.patch(`/donations/${editing._id}`, payload);
        setNotice("Donation updated.");
      } else {
        await api.post("/donations", payload);
        setNotice("Donation published.");
      }
      setEditing(null);
      setForm(emptyForm);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.details?.[0]?.message || requestError.response?.data?.message || "Unable to save donation.");
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (donation) => {
    if (!window.confirm("Cancel this donation? This action cannot be undone.")) return;
    try {
      await api.delete(`/donations/${donation._id}`);
      setNotice("Donation cancelled.");
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to cancel donation.");
    }
  };

  const loadRequests = async (donation) => {
    try {
      const response = await api.get(`/requests/donation/${donation._id}`);
      setRequests((current) => ({ ...current, [donation._id]: response.data.requests }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load requests.");
    }
  };

  const updateRequest = async (requestId, action, donationId) => {
    if (["reject", "collect"].includes(action) && !window.confirm(`${action === "reject" ? "Reject" : "Confirm collection for"} this request?`)) return;
    try {
      await api.patch(`/requests/${requestId}/${action}`);
      setNotice(action === "accept" ? "Request accepted." : action === "reject" ? "Request rejected." : "Collection confirmed.");
      await load();
      await loadRequests({ _id: donationId });
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to update request.");
    }
  };

  return (
    <div className="dashboard-page">
      <div className="page-heading">
        <div><p className="eyebrow">Donor</p><h1>My donations</h1></div>
        <button className="button button-primary" type="button" onClick={openCreate}><Plus size={17} /> New donation</button>
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="toolbar-card">
        <form className="donation-form" onSubmit={save}>
          <div className="form-grid">
            <label>Title<input required minLength="3" maxLength="120" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label>Food category<input required maxLength="60" value={form.foodCategory} onChange={(event) => setForm({ ...form, foodCategory: event.target.value })} /></label>
            <label>Quantity<input required type="number" min="0.01" step="0.01" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
            <label>Unit<input required maxLength="30" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} /></label>
            <label>Expiry date<input required type="datetime-local" value={form.expiryDate} onChange={(event) => setForm({ ...form, expiryDate: event.target.value })} /></label>
            <label>Image URL<input type="url" value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} /></label>
          </div>
          <label>Pickup address<textarea required minLength="5" maxLength="500" value={form.pickupAddress} onChange={(event) => setForm({ ...form, pickupAddress: event.target.value })} /></label>
          <label>Description<textarea required minLength="5" maxLength="2000" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          <div className="form-actions">
            {editing && <button className="button button-secondary" type="button" onClick={() => { setEditing(null); setForm(emptyForm); }}>Clear</button>}
            <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving..." : editing ? "Save changes" : "Publish donation"}</button>
          </div>
        </form>
      </div>

      {loading ? <div className="app-loading compact">Loading donations...</div> : donations.length === 0 ? (
        <div className="empty-state"><strong>No donations yet</strong><span>Publish your first surplus food donation.</span></div>
      ) : (
        <div className="card-list">
          {donations.map((donation) => (
            <article className="data-card" key={donation._id}>
              <div className="card-top">
                <div><p className="card-kicker">{donation.foodCategory}</p><h2>{donation.title}</h2></div>
                <StatusBadge status={donation.status} />
              </div>
              <p className="card-description">{donation.description}</p>
              <div className="data-grid">
                <span><small>Available</small><strong>{Math.max(0, donation.quantity - (donation.allocatedQuantity || 0))} {donation.unit}</strong></span>
                <span><small>Total</small><strong>{donation.quantity} {donation.unit}</strong></span>
                <span><small>Expires</small><strong>{new Date(donation.expiryDate).toLocaleString()}</strong></span>
              </div>
              <div className="card-actions">
                {!["COMPLETED", "CANCELLED"].includes(donation.status) && <button className="button button-secondary button-small" type="button" onClick={() => openEdit(donation)}><Pencil size={15} /> Edit</button>}
                {donation.status === "AVAILABLE" && <button className="button button-danger button-small" type="button" onClick={() => cancel(donation)}><Trash2 size={15} /> Cancel</button>}
                <button className="button button-secondary button-small" type="button" onClick={() => loadRequests(donation)}><Users size={15} /> Requests</button>
              </div>

              {requests[donation._id] && (
                <div className="request-list">
                  {requests[donation._id].length === 0 ? <p className="muted">No requests yet.</p> : requests[donation._id].map((request) => (
                    <div className="request-row" key={request._id}>
                      <div><strong>{request.requestedQuantity} requested</strong><StatusBadge status={request.status} /></div>
                      {request.status === "PENDING" && <div className="inline-actions">
                        <button className="button button-primary button-small" type="button" onClick={() => updateRequest(request._id, "accept", donation._id)}>Accept</button>
                        <button className="button button-secondary button-small" type="button" onClick={() => updateRequest(request._id, "reject", donation._id)}>Reject</button>
                      </div>}
                      {request.status === "ACCEPTED" && <button className="button button-primary button-small" type="button" onClick={() => updateRequest(request._id, "collect", donation._id)}>Confirm collected</button>}
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
