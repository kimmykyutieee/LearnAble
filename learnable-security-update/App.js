import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Platform, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import LearnAbleApp from './LearnAbleApp';
import AuthScreen from './src/screens/AuthScreen';
import AdminPanel from './src/screens/AdminPanel';
import { getDb } from './src/db';
import { hasUsers, logout, tryOpenAdmin, countNewAlerts } from './src/auth';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [newAlerts, setNewAlerts] = useState(0);

  useEffect(() => {
    (async () => {
      await getDb();
      setNeedsSetup(!(await hasUsers()));
      setBooting(false);
    })();
  }, []);

  const refreshAlerts = useCallback(async () => {
    if (user && user.role === 'admin') setNewAlerts(await countNewAlerts());
  }, [user]);
  useEffect(() => { refreshAlerts(); }, [refreshAlerts, showAdmin]);

  const doLogout = async () => {
    if (user) await logout(user);
    setUser(null);
    setShowAdmin(false);
    setNewAlerts(0);
  };

  const openAdmin = async () => {
    const res = await tryOpenAdmin(user);
    if (res.ok) setShowAdmin(true); else Alert.alert('Access denied', res.error);
  };

  if (booting) return <View style={styles.center}><ActivityIndicator size="large" color="#0066CC" /></View>;
  if (!user) return <AuthScreen needsSetup={needsSetup} onSetupDone={() => setNeedsSetup(false)} onAuthed={setUser} />;

  return (
    <View style={styles.root}>
      {!showAdmin && (
        <View style={styles.bar}>
          <Text style={styles.who} numberOfLines={1}>{user.fullName} · {user.role === 'admin' ? 'Admin' : 'Staff'}</Text>
          <TouchableOpacity style={styles.barBtn} onPress={openAdmin} accessibilityLabel="Admin panel">
            <Ionicons name={user.role === 'admin' ? 'shield-checkmark' : 'lock-closed'} size={20} color="#fff" />
            <Text style={styles.barText}>Admin{newAlerts > 0 ? ` (${newAlerts})` : ''}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.barBtn} onPress={doLogout} accessibilityLabel="Log out">
            <Ionicons name="log-out" size={20} color="#fff" />
            <Text style={styles.barText}>Log out</Text>
          </TouchableOpacity>
        </View>
      )}
      {/* The learning app stays mounted so quiz and routine progress is kept while the admin panel is open */}
      <View style={[styles.root, showAdmin && { display: 'none' }]}><LearnAbleApp /></View>
      {showAdmin && <AdminPanel user={user} onClose={() => setShowAdmin(false)} onLoggedOut={doLogout} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bar: { backgroundColor: '#0066CC', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10, paddingTop: (Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 44) + 6 },
  who: { flex: 1, color: '#fff', fontSize: 16, fontWeight: '700' },
  barBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.2)', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10 },
  barText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
