import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert, Vibration, ActivityIndicator, Platform, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createUser, login } from '../auth';
import { passwordChecks } from '../security';

// mode: 'setup' (first run, creates the Admin) or 'login' (login + staff sign-up)
export default function AuthScreen({ needsSetup, onAuthed, onSetupDone }) {
  const [mode, setMode] = useState(needsSetup ? 'setup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const creating = mode === 'setup' || mode === 'register';
  const title = mode === 'setup' ? 'Create the Admin account' : mode === 'register' ? 'Create a Staff account' : 'Welcome to LearnAble';

  const showAlert = (alert) => {
    if (!alert) return;
    Vibration.vibrate([0, 400, 200, 400]);
    Alert.alert('Security alert', alert.message);
  };

  const submit = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (creating) {
        const res = await createUser({ username, password, fullName, role: mode === 'setup' ? 'admin' : 'staff' });
        if (!res.ok) { setError(res.error); showAlert(res.alert); return; }
        if (mode === 'setup') {
          const lg = await login(username, password);
          if (lg.ok) { onSetupDone(); onAuthed(lg.user); }
          return;
        }
        setInfo('Account created. You can log in now.');
        setMode('login');
        setPassword('');
        return;
      }
      const res = await login(username, password);
      if (!res.ok) { setError(res.error); showAlert(res.alert); setPassword(''); return; }
      onAuthed(res.user);
    } catch (e) {
      setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const checks = passwordChecks(password, username);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.logo}><Ionicons name="school" size={56} color="#0066CC" /></View>
      <Text style={styles.brand}>LearnAble</Text>
      <Text style={styles.title}>{title}</Text>

      {creating && (
        <>
          <Text style={styles.label}>Full name</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="e.g. Juan Dela Cruz" maxLength={60} accessibilityLabel="Full name" />
        </>
      )}

      <Text style={styles.label}>Username</Text>
      <TextInput style={styles.input} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} placeholder="4-20 letters, numbers, _" maxLength={20} accessibilityLabel="Username" />

      <Text style={styles.label}>Password</Text>
      <View style={styles.pwRow}>
        <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} value={password} onChangeText={setPassword} secureTextEntry={!showPw} autoCapitalize="none" autoCorrect={false} placeholder="Password" maxLength={64} accessibilityLabel="Password" />
        <TouchableOpacity onPress={() => setShowPw(!showPw)} style={styles.eye} accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
          <Ionicons name={showPw ? 'eye-off' : 'eye'} size={26} color="#0066CC" />
        </TouchableOpacity>
      </View>

      {creating && password.length > 0 && (
        <View style={styles.checks}>
          {checks.map((c) => (
            <Text key={c.label} style={[styles.check, { color: c.ok ? '#1B7F3B' : '#B3261E' }]}>{c.ok ? '✓' : '✗'} {c.label}</Text>
          ))}
        </View>
      )}

      {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      {!!info && <Text style={styles.info}>{info}</Text>}

      <TouchableOpacity style={[styles.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{mode === 'login' ? 'Log in' : 'Create account'}</Text>}
      </TouchableOpacity>

      {mode === 'login' && (
        <TouchableOpacity style={styles.link} onPress={() => { setMode('register'); setError(''); setInfo(''); }}>
          <Text style={styles.linkText}>New here? Create a Staff account</Text>
        </TouchableOpacity>
      )}
      {mode === 'register' && (
        <TouchableOpacity style={styles.link} onPress={() => { setMode('login'); setError(''); }}>
          <Text style={styles.linkText}>Back to log in</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { padding: 24, paddingTop: (Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 48) + 16 },
  logo: { alignSelf: 'center', width: 96, height: 96, borderRadius: 48, backgroundColor: '#E3F2FD', alignItems: 'center', justifyContent: 'center' },
  brand: { fontSize: 34, fontWeight: '800', color: '#0066CC', textAlign: 'center', marginTop: 8 },
  title: { fontSize: 20, fontWeight: '600', color: '#1A1A1A', textAlign: 'center', marginBottom: 20, marginTop: 4 },
  label: { fontSize: 18, fontWeight: '600', color: '#1A1A1A', marginBottom: 6 },
  input: { borderWidth: 2, borderColor: '#0066CC', borderRadius: 12, padding: 14, fontSize: 18, marginBottom: 16, color: '#1A1A1A', backgroundColor: '#FFFFFF' },
  pwRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  eye: { padding: 12 },
  checks: { marginBottom: 12, paddingLeft: 4 },
  check: { fontSize: 16, marginBottom: 2 },
  error: { color: '#B3261E', fontSize: 17, fontWeight: '600', marginBottom: 12 },
  info: { color: '#1B7F3B', fontSize: 17, fontWeight: '600', marginBottom: 12 },
  button: { backgroundColor: '#0066CC', borderRadius: 14, paddingVertical: 18, alignItems: 'center', marginTop: 4 },
  buttonText: { color: '#FFFFFF', fontSize: 20, fontWeight: '700' },
  link: { padding: 16, alignItems: 'center' },
  linkText: { color: '#0066CC', fontSize: 18, fontWeight: '600' },
});
