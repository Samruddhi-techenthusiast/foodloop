import { useEffect, useState } from "react";
import api from "../api/axios";
import StatusBadge from "../components/StatusBadge";

export default function AdminDashboard() {
  const [tab, setTab] = useState("overview");
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [pending, setPending] = useState([]);
  const [donations, setDonations] = useState([]);
  const [filters, setFilters] = useState({ q: "", role: "", isActive: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadOverview = async () => {
    setLoading(true);
    setError("");
    try {
      const [statsResponse, pendingResponse] = await Promise.all([
        api.get("/admin/dashboard"),
        api.get("/admin/recipients/pending"),
      ]);
      setStats(statsResponse.data.stats);
      setPending(pendingResponse.data.users);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load admin overview.");
    } finally {
      setLoading(false);
    }
  };

  const loadUsers = async () => {
    setLoading(true);
    setError("");
    try {
      const params = { limit: 100 };
      if (filters.q) params.q = filters.q;
      if (filters.role) params.role = filters.role;
      if (filters.isActive !== "") params.isActive = filters.isActive;
      const response = await api.get("/admin/users", { params });
      setUsers(response.data.users);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load users.");
    } finally {
      setLoading(false);
    }
  };

  const loadDonations = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/admin/donations", { params: { limit: 100 } });
      setDonations(response.data.donations);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load donations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "overview") loadOverview();
    if (tab === "users") loadUsers();
    if (tab === "donations") loadDonations();
  }, [tab]);

  const updateVerification = async (id, status) => {
    if (!window.confirm(`${status === "APPROVED" ? "Approve" : "Reject"} this recipient?`)) return;
    try {
      await api.patch(`/admin/recipients/${id}/verification`, { status });
      setNotice(`Recipient verification ${status.toLowerCase()}.`);
      await loadOverview();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to update verification.");
    }
  };

  const updateUserStatus = async (user, isActive) => {
    if (!window.confirm(`${isActive ? "Activate" : "Deactivate"} ${user.name}?`)) return;
    try {
      await api.patch(`/admin/users/${user._id}/status`, { isActive });
      setNotice(`User ${isActive ? "activated" : "deactivated"}.`);
      await loadUsers();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to update user.");
    }
  };

  const cancelDonation = async (donation) => {
    if (!window.confirm("Cancel this donation and cancel active requests?")) return;
    try {
      await api.patch(`/admin/donations/${donation._id}/cancel`);
      setNotice("Donation cancelled.");
      await loadDonations();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to cancel donation.");
    }
  };

  return (
    <div className="dashboard-page">
      <div className="page-heading"><div><p className="eyebrow">Administration</p><h1>Platform dashboard</h1></div></div>
      <div className="tabs" role="tablist">
        {[["overview", "Overview"], ["users", "Users"], ["donations", "Donations"]].map(([key, label]) => <button key={key} className={tab === key ? "tab active" : "tab"} type="button" onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {loading ? <div className="app-loading compact">Loading platform data...</div> : (
        <>
          {tab === "overview" && stats && (
            <>
              <div className="stat-grid">
                {[["Users", stats.totalUsers], ["Donors", stats.totalDonors], ["Recipients", stats.totalRecipients], ["Verified recipients", stats.verifiedRecipients], ["Pending verification", stats.pendingRecipientVerifications], ["Donations", stats.totalDonations], ["Available", stats.availableDonations], ["Completed", stats.completedDonations], ["Collected quantity", stats.totalCollectedQuantity]].map(([label, value]) => (
                  <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></article>
                ))}
              </div>
              <section className="admin-section"><h2>Pending recipient verification</h2>{pending.length === 0 ? <div className="empty-state"><strong>No pending recipients</strong></div> : <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Actions</th></tr></thead><tbody>{pending.map((user) => <tr key={user._id}><td>{user.name}</td><td>{user.email}</td><td>{user.phone}</td><td><div className="inline-actions"><button className="button button-primary button-small" type="button" onClick={() => updateVerification(user._id, "APPROVED")}>Approve</button><button className="button button-danger button-small" type="button" onClick={() => updateVerification(user._id, "REJECTED")}>Reject</button></div></td></tr>)}</tbody></table></div>}</section>
            </>
          )}

          {tab === "users" && (
            <>
              <div className="search-panel">
                <label><span>Search</span><input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Name or email" /></label>
                <label><span>Role</span><select value={filters.role} onChange={(event) => setFilters({ ...filters, role: event.target.value })}><option value="">All roles</option><option value="DONOR">Donor</option><option value="RECIPIENT">Recipient</option><option value="ADMIN">Admin</option></select></label>
                <label><span>Status</span><select value={filters.isActive} onChange={(event) => setFilters({ ...filters, isActive: event.target.value })}><option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option></select></label>
                <button className="button button-primary" type="button" onClick={loadUsers}>Apply filters</button>
              </div>
              <div className="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead><tbody>{users.map((user) => <tr key={user._id}><td><strong>{user.name}</strong><small>{user.email}</small></td><td><StatusBadge status={user.role} /></td><td>{user.role === "RECIPIENT" ? <StatusBadge status={user.verificationStatus || (user.isVerified ? "APPROVED" : "PENDING")} /> : "-"}</td><td><StatusBadge status={user.isActive ? "ACTIVE" : "INACTIVE"} /></td><td><button className={user.isActive ? "button button-danger button-small" : "button button-primary button-small"} type="button" onClick={() => updateUserStatus(user, !user.isActive)}>{user.isActive ? "Deactivate" : "Activate"}</button></td></tr>)}</tbody></table></div>
            </>
          )}

          {tab === "donations" && (
            <div className="card-list">{donations.length === 0 ? <div className="empty-state"><strong>No donations</strong></div> : donations.map((donation) => <article className="data-card" key={donation._id}><div className="card-top"><div><p className="card-kicker">{donation.foodCategory}</p><h2>{donation.title}</h2></div><StatusBadge status={donation.status} /></div><p className="muted">Donor: {donation.donor?.name || "Unknown"}</p><div className="data-grid"><span><small>Quantity</small><strong>{donation.quantity} {donation.unit}</strong></span><span><small>Allocated</small><strong>{donation.allocatedQuantity || 0}</strong></span><span><small>Collected</small><strong>{donation.collectedQuantity || 0}</strong></span></div>{!["COMPLETED", "CANCELLED"].includes(donation.status) && <div className="card-actions"><button className="button button-danger button-small" type="button" onClick={() => cancelDonation(donation)}>Cancel donation</button></div>}</article>)}</div>
          )}
        </>
      )}
    </div>
  );
}
