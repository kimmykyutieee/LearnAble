# LearnAble: An Inclusive Learning Companion

LearnAble is an Android mobile app that helps children and persons with disabilities learn through accessible technology. It combines a quiz module with text-to-speech, sign language flashcards, and a daily routine reminder list in one lightweight app.

This project is also the **IT311 Information Assurance and Security** Secure Mini System. It adds a security layer on top of the learning app: secure login, roles, an audit log, intrusion alerts, encryption, and encrypted backups.

## Learning features

| Module | What it does |
|---|---|
| Learning Quiz | Multiple-choice quizzes by category, with explanations and text-to-speech |
| Sign Language | Flashcards for basic signs, with step-by-step instructions |
| Daily Routine | Add, edit, complete and delete daily tasks |
| Accessibility | Large buttons and fonts, high-contrast colors, simple navigation, audio support |

## Security features (IT311)

| # | Feature | How it is done |
|---|---|---|
| 1 | Secure login | Passwords are hashed with PBKDF2-HMAC-SHA256 and a unique random salt per user. Only the hash is stored. |
| 2 | Password rules and lockout | Minimum 8 characters with upper case, lower case, number and symbol. The account locks for 15 minutes after 5 failed logins. |
| 3 | Roles | **Admin** and **Staff**. Admin-only functions re-check the role in the database, not only in the screen. Denied attempts are logged. |
| 4 | Audit log | Logins, failures, lockouts, role changes and backups are recorded. Each entry is hash-chained, so edits can be detected. |
| 5 | Intrusion alert | 3 failed logins in a row, a lockout, a blocked injection attempt or denied access raises an alert (vibration, popup, and an Alerts tab for the Admin). |
| 6 | Encryption (AES) | User full names and backup files are encrypted with AES-256-CBC plus an HMAC-SHA256 integrity tag. The key is kept in the device keystore. |
| 7 | Backup and restore | The Admin can create and restore encrypted backups of users and the audit log. |
| 8 | Input validation | All SQL uses parameterized queries. Usernames and names are validated, and SQL injection patterns are blocked and logged. |

### Roles

| Role | Can do |
|---|---|
| Admin | Use the learning app, manage users (unlock, change role, delete), view the audit log and alerts, back up and restore |
| Staff | Use the learning app. Cannot open the Admin panel. |

The first account created on a new install becomes the Admin. Everyone who signs up afterwards is Staff.

## Tech stack

- React Native with Expo (SDK 58)
- SQLite (`expo-sqlite`) for local storage
- `expo-crypto`, `@noble/hashes` and `aes-js` for hashing and encryption
- `expo-secure-store` for the encryption key
- `expo-speech` for text-to-speech
- `expo-file-system` for backups

## Getting started

You need Node.js (LTS), the **Expo Go** app on your Android phone, and a phone and PC on the same Wi-Fi.

```bash
npm install
npx expo start
```

Scan the QR code with Expo Go. Do not use the web version, because the security features are built for the phone.

If Expo Go reports a version mismatch, run `npx expo install --fix`.

## How to try the security features

1. Open the app and create the **Admin** account. Watch the password checklist.
2. Log out and create a **Staff** account.
3. Enter a wrong password 3 times for the Staff user to see the intrusion alert, and 5 times to see the lockout.
4. Type `' OR '1'='1` as the username to see the injection block.
5. As Staff, tap **Admin** to see "Access denied". As Admin, open the panel and check **Users**, **Audit Log**, **Alerts** and **Backup**.
6. Back up, delete a user, then restore the backup.

## Project structure

```
App.js                  Login gate, top bar, and Admin panel switch
LearnAbleApp.js         The learning app (quiz, sign language, routines)
src/
  db.js                 SQLite setup (users and audit_log tables)
  security.js           Hashing, password rules, AES, input validation
  auth.js               Login, lockout, roles, audit log, alerts, backup
  screens/
    AuthScreen.js       Login, sign-up and first-run Admin setup
    AdminPanel.js       Users, audit log, alerts, backup
```

## Known limitations

- The app is offline-only. The lockout counter is stored on the phone, so clearing the app's data resets it.
- Backups are encrypted with a key that stays on the device, so they can only be restored on the same phone.
- PBKDF2 runs 10,000 iterations to keep login fast on phones. A server-based system should use many more.
- Accounts and data are local to one device. There is no cloud sync or password reset by email.

## Future enhancements

Cloud sync and a parental dashboard, gamification (stars and badges), more quiz and sign content, and AR flashcards.

## Team

| Member | Role |
|---|---|
| Cortezo, Kim O. | Leader, Frontend, Documentation |
| Tabaniag, J-vhonne | Backend and Database |
| Pelarija, Rishalenn | Device features and integration |
| Bacus, Lyra Suziene | Tester / QA |
| Jaway, Khristal | Frontend, Documentation and Diagrams |

IT311 Information Assurance and Security, USTP CDO. Instructor: Isabelle Jane C. Raniego, MIT.
