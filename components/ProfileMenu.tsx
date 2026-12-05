"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type ProfileMenuProps = {
  name: string;
  onProfile: () => void;
  onSignOut: () => void;
};

export function ProfileMenu({ name, onProfile, onSignOut }: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  const showPasswordForm = () => {
    setChangingPassword(true);
    setMessage("");
  };

  const updatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    if (password.length < 6) { setMessage("Password must be at least 6 characters."); return; }
    if (password !== confirmPassword) { setMessage("Passwords do not match."); return; }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) { setMessage(error.message); return; }
    setPassword(""); setConfirmPassword(""); setChangingPassword(false); setMessage("Password changed successfully.");
  };

  const goToProfile = () => { setOpen(false); setChangingPassword(false); onProfile(); };

  return (
    <div className="profile-menu" ref={menuRef}>
      <button className="profile-menu-trigger" type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <span className="profile-menu-name">{name}</span>
        <span className="profile-menu-initial" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        <span className="profile-menu-chevron" aria-hidden="true">⌄</span>
      </button>
      {open && <div className="profile-menu-popover" role="menu">
        {!changingPassword ? <>
          <div className="profile-menu-heading"><span className="profile-menu-avatar">{name.charAt(0).toUpperCase()}</span><div><strong>{name}</strong><small>Account settings</small></div></div>
          <button className="profile-menu-item" type="button" role="menuitem" onClick={goToProfile}><span>◎</span>Profile</button>
          <button className="profile-menu-item" type="button" role="menuitem" onClick={showPasswordForm}><span>⌑</span>Change password</button>
          <button className="profile-menu-item profile-menu-logout" type="button" role="menuitem" onClick={onSignOut}><span>↪</span>Log out</button>
          {message && <p className="profile-menu-message">{message}</p>}
        </> : <form className="profile-password-form" onSubmit={updatePassword}>
          <div className="profile-menu-heading"><span className="profile-menu-avatar">⌑</span><div><strong>Change password</strong><small>Use at least 6 characters</small></div></div>
          <label>New password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required /></label>
          <label>Confirm password<input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" required /></label>
          <div className="profile-menu-actions"><button className="dashboard-outline-button" type="button" onClick={() => setChangingPassword(false)}>Cancel</button><button className="dashboard-button" type="submit">Save password</button></div>
          {message && <p className="profile-menu-message">{message}</p>}
        </form>}
      </div>}
    </div>
  );
}
