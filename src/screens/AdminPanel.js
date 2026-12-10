import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, FlatList, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Auth from '../auth';

const TABS = [['users', 'Users'], ['log', 'Audit Log'], ['alerts', 'Alerts'], ['backup', 'Backup']];
const COLORS = { info: '#1A1A1A', warn: '#B26A00', alert: '#B3261E' };
const fmt = (ts) => new Date(ts).toLocaleString();

export default function AdminPanel({ user, onClose, onLoggedOut }) {
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [log, setLog] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [backups, setBackups] = useState([]);
  const [integrity, setIntegrity] = useState('');
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      setUsers(await Auth.listUsers(user.id));
      setLog(await Auth.listAudit(user.id));
      setAlerts(await Auth.listAudit(user.id, { alertsOnly: true }));
      setBackups(await Auth.listBackups(user.id));
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  }, [user.id]);

  useEffect(() => { refresh(); }, [refresh]);

  const run = async (fn, okMsg) => {
    try { await fn(); if (okMsg) setMsg(okMsg); await refresh(); } catch (e) { Alert.alert('Error', e.message); }
  };
  const confirm = (title, text, fn) => Alert.alert(title, text, [{ text: 'Cancel', style: 'cancel' }, { text: 'Yes', style: 'destructive', onPress: fn }]);

  const unacked = alerts.filter((a) => !a.acked).length;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Admin Panel</Text>
        <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel="Back to the app">
          <Ionicons name="arrow-back" size={22} color="#fff" /><Text style={styles.closeText}>Back</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tabs}>
        {TABS.map(([key, label]) => (
          <TouchableOpacity key={key} style={[styles.tab, tab === key && styles.tabOn]} onPress={() => { setTab(key); setMsg(''); }}>
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{label}{key === 'alerts' && unacked > 0 ? ` (${unacked})` : ''}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!!msg && <Text style={styles.msg}>{msg}</Text>}

      {tab === 'users' && (
        <ScrollView contentContainerStyle={styles.pad}>
          {users.map((u) => (
            <View key={u.id} style={styles.card}>
              <Text style={styles.name}>{u.fullName} <Text style={styles.role}>({u.role})</Text></Text>
              <Text style={styles.meta}>@{u.username}{u.locked ? '  🔒 locked' : ''}</Text>
              <Text style={styles.enc} numberOfLines={1}>Name in DB: {u.nameEnc}</Text>
              <Text style={styles.enc} numberOfLines={2}>Password in DB: {u.passwordHash}</Text>
              {u.id !== user.id && (
                <View style={styles.row}>
                  {u.locked && <Small label="Unlock" onPress={() => run(() => Auth.unlockUser(user.id, u.id), 'User unlocked.')} />}
                  <Small label={u.role === 'admin' ? 'Make Staff' : 'Make Admin'} onPress={() => confirm('Change role', `Make @${u.username} ${u.role === 'admin' ? 'Staff' : 'Admin'}?`, () => run(() => Auth.setUserRole(user.id, u.id, u.role === 'admin' ? 'staff' : 'admin'), 'Role changed.'))} />
                  <Small danger label="Delete" onPress={() => confirm('Delete user', `Delete @${u.username}?`, () => run(() => Auth.deleteUser(user.id, u.id), 'User deleted.'))} />
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      {tab === 'log' && (
        <View style={{ flex: 1 }}>
          <View style={[styles.row, styles.pad]}>
            <Small label="Verify log integrity" onPress={async () => { const r = await Auth.verifyAuditChain(user.id); setIntegrity(r.ok ? `✓ ${r.count} entries verified. No tampering found.` : `✗ Entry #${r.badId} was changed!`); }} />
          </View>
          {!!integrity && <Text style={[styles.msg, integrity.startsWith('✗') && { color: '#B3261E' }]}>{integrity}</Text>}
          <FlatList data={log} keyExtractor={(i) => String(i.id)} contentContainerStyle={styles.pad} renderItem={({ item }) => <LogRow item={item} />} ListEmptyComponent={<Text style={styles.meta}>No entries.</Text>} />
        </View>
      )}

      {tab === 'alerts' && (
        <View style={{ flex: 1 }}>
          <View style={[styles.row, styles.pad]}>
            <Small label="Mark all as read" onPress={() => run(() => Auth.ackAlerts(user.id), 'Alerts marked as read.')} />
          </View>
          <FlatList data={alerts} keyExtractor={(i) => String(i.id)} contentContainerStyle={styles.pad} renderItem={({ item }) => <LogRow item={item} showNew />} ListEmptyComponent={<Text style={styles.meta}>No security alerts. 🎉</Text>} />
        </View>
      )}

      {tab === 'backup' && (
        <ScrollView contentContainerStyle={styles.pad}>
          <Text style={styles.meta}>Backups are encrypted with AES-256 and saved on this device.</Text>
          <TouchableOpacity style={styles.bigBtn} onPress={() => run(async () => { const n = await Auth.backupNow(user.id); setMsg(`Backup saved: ${n}`); })}>
            <Text style={styles.bigBtnText}>Back up now</Text>
          </TouchableOpacity>
          <Text style={[styles.name, { marginTop: 18 }]}>Available backups</Text>
          {backups.length === 0 && <Text style={styles.meta}>No backups yet.</Text>}
          {backups.map((b) => (
            <View key={b} style={styles.card}>
              <Text style={styles.meta}>{b}</Text>
              <Small label="Restore" onPress={() => confirm('Restore backup', 'This replaces all current users and the audit log with the backup. Continue?', async () => {
                try {
                  const r = await Auth.restoreBackup(user.id, b);
                  if (r.loggedOut) { Alert.alert('Restored', 'Your account is not in this backup. Please log in again.'); onLoggedOut(); } else { setMsg('Backup restored.'); await refresh(); }
                } catch (e) { Alert.alert('Restore failed', e.message); }
              })} />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function LogRow({ item, showNew }) {
  return (
    <View style={styles.logRow}>
      <Text style={[styles.logAction, { color: COLORS[item.severity] || COLORS.info }]}>{item.action}{showNew && !item.acked ? '  • NEW' : ''}</Text>
      <Text style={styles.meta}>{fmt(item.ts)}  ·  user: {item.username}</Text>
      {!!item.details && <Text style={styles.meta}>{item.details}</Text>}
    </View>
  );
}

function Small({ label, onPress, danger }) {
  return (
    <TouchableOpacity style={[styles.small, danger && { backgroundColor: '#B3261E' }]} onPress={onPress}>
      <Text style={styles.smallText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F9FF' },
  header: { backgroundColor: '#0066CC', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  closeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 },
  closeText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#D0E2F5' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabOn: { borderBottomWidth: 4, borderColor: '#0066CC' },
  tabText: { fontSize: 15, color: '#444', fontWeight: '600' },
  tabTextOn: { color: '#0066CC', fontWeight: '800' },
  pad: { padding: 16 },
  msg: { color: '#1B7F3B', fontSize: 16, fontWeight: '600', paddingHorizontal: 16, paddingTop: 10 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#D0E2F5' },
  name: { fontSize: 19, fontWeight: '700', color: '#1A1A1A' },
  role: { fontSize: 16, color: '#0066CC' },
  meta: { fontSize: 15, color: '#444', marginTop: 2 },
  enc: { fontSize: 12, color: '#777', marginTop: 4, fontFamily: 'monospace' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  small: { backgroundColor: '#0066CC', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, marginTop: 6 },
  smallText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  bigBtn: { backgroundColor: '#0066CC', borderRadius: 14, paddingVertical: 18, alignItems: 'center', marginTop: 14 },
  bigBtnText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  logRow: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#E3ECF7' },
  logAction: { fontSize: 16, fontWeight: '800' },
});
