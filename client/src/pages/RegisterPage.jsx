import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const initialForm = {
  name: "",
  email: "",
  password: "",
  phone: "",
  role: "DONOR",
};

export default function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setError("");

    if (form.name.trim().length < 2) return setError("Name must be at least 2 characters.");
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return setError("Enter a valid email address.");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    if (form.phone.trim().length < 7) return setError("Enter a valid phone number.");

    setSubmitting(true);
    try {
      await register(form);
      navigate("/login", { replace: true, state: { registered: true } });
    } catch (requestError) {
      const details = requestError.response?.data?.details;
      setError(details?.[0]?.message || requestError.response?.data?.message || "Unable to create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-card">
        <div>
          <p className="eyebrow">Join FoodLoop</p>
          <h1>Create an account</h1>
        </div>

        {error && <div className="alert alert-error" role="alert">{error}</div>}

        <form className="form" onSubmit={submit}>
          <label>Full name<input value={form.name} autoComplete="name" onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Email<input type="email" value={form.email} autoComplete="email" onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          <label>Phone<input value={form.phone} autoComplete="tel" onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
          <label>Password<input type="password" value={form.password} autoComplete="new-password" onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          <fieldset className="role-picker">
            <legend>I want to</legend>
            <label><input type="radio" name="role" value="DONOR" checked={form.role === "DONOR"} onChange={(event) => setForm({ ...form, role: event.target.value })} /> Donate food</label>
            <label><input type="radio" name="role" value="RECIPIENT" checked={form.role === "RECIPIENT"} onChange={(event) => setForm({ ...form, role: event.target.value })} /> Receive food</label>
          </fieldset>
          <button className="button button-primary" type="submit" disabled={submitting}>{submitting ? "Creating account..." : "Create account"}</button>
        </form>

        <p className="auth-footer">Already registered? <Link to="/login">Log in</Link></p>
      </section>
    </div>
  );
}
