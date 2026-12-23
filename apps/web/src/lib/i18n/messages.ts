/**
 * Chrome strings for the shared dialog and the radar overlays.
 * English is the live catalog. Polish keeps the same keys so a locale switch
 * can read `pl` without a missing label.
 */
export interface ChromeMessages {
  dialog: { close: string };
  timeline: { open: string };
  layers: {
    heading: string;
    hint: string;
    grenades: string;
    shots: string;
    deaths: string;
    openings: string;
    names: string;
    cone: string;
    heatmap: string;
    summary: string;
  };
  playbook: {
    images: string;
    addPlaybookImage: string;
    imageUrl: string;
    imageUrlPlaceholder: string;
    add: string;
    adding: string;
    addPhoto: string;
    addPhotoLead: string;
    photoLead: string;
    photoTitle: string;
    photoTitlePlaceholder: string;
    photoDescription: string;
    photoDescriptionHint: string;
    photoDescriptionPlaceholder: string;
    cancel: string;
    delete: string;
    close: string;
    removePhoto: string;
  };
  cloud: {
    signInSteam: string;
    signOut: string;
    teams: string;
    createTeam: string;
    teamName: string;
    inviteCode: string;
    copyInvite: string;
    copyInviteLink: string;
    joinTeam: string;
    join: string;
    members: string;
    removeMember: string;
    leaveTeam: string;
    deleteTeam: string;
    rotateInvite: string;
    owner: string;
    member: string;
    noTeams: string;
    account: string;
    devSignIn: string;
    signIn: string;
    steamId: string;
    displayName: string;
    saveName: string;
    savingName: string;
    syncNotes: string;
    syncPlaybook: string;
    syncing: string;
    synced: string;
    syncFailed: string;
    visibility: string;
    private: string;
    team: string;
    link: string;
    copyShareLink: string;
    shareLink: string;
    cloudPlaybooks: string;
    importCopy: string;
    imported: string;
    readOnly: string;
    sharedPlaybook: string;
    sharedNotes: string;
    shareDenied: string;
    shareMissing: string;
    signInToOpen: string;
    cloudOff: string;
    guestHint: string;
    copied: string;
    sharedIntro: string;
    sharedTitle: string;
    createTeamFirst: string;
    loading: string;
    strats: string;
    rounds: string;
    liveStart: string;
    liveStarting: string;
    liveEnd: string;
    liveJoinLink: string;
    liveCopyLink: string;
    liveFollow: string;
    liveEnded: string;
    liveParticipants: string;
    liveVisibility: string;
    liveAnyone: string;
    livePing: string;
    liveTitle: string;
    liveIntro: string;
    liveMissing: string;
    liveDenied: string;
    liveSignIn: string;
    liveChat: string;
    liveChatClose: string;
    liveChatSend: string;
    liveChatPlaceholder: string;
    liveHostBadge: string;
    saveRounds: string;
    saveRoundsConfirm: string;
    savedRoundTitle: string;
    savedRoundPick: string;
    savedRoundDelete: string;
  };
  header: {
    export: string;
    exportCsv: string;
    exportPdf: string;
    exporting: string;
    exportCsvAggregated: string;
    exportPdfAggregated: string;
  };
}

export const en = {
  dialog: { close: "Close" },
  timeline: { open: "Stats timeline" },
  layers: {
    heading: "Radar overlays",
    hint: "This demo only. Defaults for the next demo stay under Default layers.",
    grenades: "Nades",
    shots: "Shots",
    deaths: "Deaths",
    openings: "FK",
    names: "Names",
    cone: "Cone",
    heatmap: "Heat",
    summary: "Summary",
  },
  playbook: {
    images: "Images",
    addPlaybookImage: "Add playbook image",
    imageUrl: "Image URL",
    imageUrlPlaceholder: "https://i.imgur.com/…",
    add: "Add",
    adding: "Adding…",
    addPhoto: "Add photo",
    addPhotoLead: "Choose a PNG, JPEG, or WebP, or paste an image URL.",
    photoLead:
      "Place a photo pin or drop a PNG, JPEG, or WebP on the radar ({max} MB max). Files stay on this machine.",
    photoTitle: "Photo title",
    photoTitlePlaceholder: "Window smoke from T spawn",
    photoDescription: "Photo description",
    photoDescriptionHint:
      "Where the utility lands and how to throw it. The filename can stay generic.",
    photoDescriptionPlaceholder: "Stand, aim, and throw…",
    cancel: "Cancel",
    delete: "Delete",
    close: "Close",
    removePhoto: "Remove {name}",
  },
  cloud: {
    signInSteam: "Sign in with Steam",
    signOut: "Sign out",
    teams: "Teams",
    createTeam: "Create team",
    teamName: "Team name",
    inviteCode: "Invite code",
    copyInvite: "Copy invite code",
    copyInviteLink: "Copy invite link",
    joinTeam: "Join team",
    join: "Join",
    members: "Members",
    removeMember: "Remove",
    leaveTeam: "Leave",
    deleteTeam: "Delete team",
    rotateInvite: "Rotate invite code",
    owner: "Owner",
    member: "Member",
    noTeams: "You are not in a team yet.",
    account: "Account",
    devSignIn: "Dev sign in",
    signIn: "Sign in",
    steamId: "Steam ID",
    displayName: "Display name",
    saveName: "Save name",
    savingName: "Saving…",
    syncNotes: "Sync notes",
    syncPlaybook: "Sync playbook",
    syncing: "Syncing…",
    synced: "Synced",
    syncFailed: "Sync failed",
    visibility: "Visibility",
    private: "Private",
    team: "Team",
    link: "Link",
    copyShareLink: "Copy share link",
    shareLink: "Share link",
    cloudPlaybooks: "Cloud playbooks",
    importCopy: "Import a copy",
    imported: "A copy was saved in this browser.",
    readOnly: "Read-only",
    sharedPlaybook: "Shared playbook",
    sharedNotes: "Shared notes",
    shareDenied: "You do not have access to this share.",
    shareMissing: "This share link is not available.",
    signInToOpen: "Sign in with Steam to open this team share.",
    cloudOff: "Cloud sharing is not configured on this analyzer.",
    guestHint: "Read-only. The demo file stays on the owner's machine.",
    copied: "Copied",
    sharedIntro: "Open a shared playbook or note. The demo file stays on the owner's machine.",
    sharedTitle: "Shared",
    createTeamFirst: "Create or join a team first.",
    loading: "Loading…",
    strats: "Strats",
    rounds: "Rounds",
    liveStart: "Start live session",
    liveStarting: "Starting…",
    liveEnd: "End session",
    liveJoinLink: "Join link",
    liveCopyLink: "Copy join link",
    liveFollow: "Follow host",
    liveEnded: "The host ended this live session.",
    liveParticipants: "Participants",
    liveVisibility: "Who can join",
    liveAnyone: "Anyone with link",
    livePing: "Ping map",
    liveTitle: "Live session",
    liveIntro: "Open a live session link to watch the host's parsed demo.",
    liveMissing: "This live session is not available.",
    liveDenied: "You do not have access to this live session.",
    liveSignIn: "Sign in with Steam to open this team live session.",
    liveChat: "Chat",
    liveChatClose: "Close chat",
    liveChatSend: "Send",
    liveChatPlaceholder: "Message the room",
    liveHostBadge: "Host",
    saveRounds: "Save rounds",
    saveRoundsConfirm: "Save selected rounds",
    savedRoundTitle: "Title",
    savedRoundPick: "Rounds to save",
    savedRoundDelete: "Delete",
  },
  header: {
    export: "Export",
    exportCsv: "Export CSV",
    exportPdf: "Export PDF",
    exporting: "Exporting…",
    exportCsvAggregated: "Export CSV is per-demo; switch off Aggregated",
    exportPdfAggregated: "Export PDF is per-demo; switch off Aggregated",
  },
} satisfies ChromeMessages;

export const pl = {
  dialog: { close: "Zamknij" },
  timeline: { open: "Oś statystyk" },
  layers: {
    heading: "Nakładki radaru",
    hint: "Tylko ta demo. Domyślne na następną demo zostają w Domyślne warstwy.",
    grenades: "Nades",
    shots: "Strzały",
    deaths: "Zgony",
    openings: "FK",
    names: "Nicki",
    cone: "Cone",
    heatmap: "Heat",
    summary: "Summary",
  },
  playbook: {
    images: "Zdjęcia",
    addPlaybookImage: "Dodaj zdjęcie do playbooka",
    imageUrl: "URL zdjęcia",
    imageUrlPlaceholder: "https://i.imgur.com/…",
    add: "Dodaj",
    adding: "Dodawanie…",
    addPhoto: "Dodaj zdjęcie",
    addPhotoLead: "Wybierz PNG, JPEG lub WebP albo wklej URL zdjęcia.",
    photoLead:
      "Postaw pinezkę zdjęcia albo upuść PNG, JPEG lub WebP na radar (maks. {max} MB). Pliki zostają na tym komputerze.",
    photoTitle: "Tytuł zdjęcia",
    photoTitlePlaceholder: "Smoke na okno z T spawnu",
    photoDescription: "Opis zdjęcia",
    photoDescriptionHint:
      "Skąd i dokąd leci granat oraz jak go rzucić. Nazwa pliku może zostać dowolna.",
    photoDescriptionPlaceholder: "Ustawienie, celownik i rzut…",
    cancel: "Anuluj",
    delete: "Usuń",
    close: "Zamknij",
    removePhoto: "Usuń {name}",
  },
  cloud: {
    signInSteam: "Zaloguj się przez Steam",
    signOut: "Wyloguj się",
    teams: "Drużyny",
    createTeam: "Utwórz drużynę",
    teamName: "Nazwa drużyny",
    inviteCode: "Kod zaproszenia",
    copyInvite: "Kopiuj kod zaproszenia",
    copyInviteLink: "Kopiuj link zaproszenia",
    joinTeam: "Dołącz do drużyny",
    join: "Dołącz",
    members: "Członkowie",
    removeMember: "Usuń",
    leaveTeam: "Opuść",
    deleteTeam: "Usuń drużynę",
    rotateInvite: "Wymień kod zaproszenia",
    owner: "Właściciel",
    member: "Członek",
    noTeams: "Nie jesteś jeszcze w żadnej drużynie.",
    account: "Konto",
    devSignIn: "Logowanie deweloperskie",
    signIn: "Zaloguj się",
    steamId: "Steam ID",
    displayName: "Nazwa",
    saveName: "Zapisz nazwę",
    savingName: "Zapisywanie…",
    syncNotes: "Synchronizuj notatki",
    syncPlaybook: "Synchronizuj playbook",
    syncing: "Synchronizacja…",
    synced: "Zsynchronizowano",
    syncFailed: "Synchronizacja nie powiodła się",
    visibility: "Widoczność",
    private: "Prywatne",
    team: "Drużyna",
    link: "Link",
    copyShareLink: "Kopiuj link udostępniania",
    shareLink: "Link udostępnienia",
    cloudPlaybooks: "Playbooki w chmurze",
    importCopy: "Importuj kopię",
    imported: "Kopia została zapisana w tej przeglądarce.",
    readOnly: "Tylko do odczytu",
    sharedPlaybook: "Udostępniony playbook",
    sharedNotes: "Udostępnione notatki",
    shareDenied: "Nie masz dostępu do tego udostępnienia.",
    shareMissing: "Ten link udostępnienia jest niedostępny.",
    signInToOpen: "Zaloguj się przez Steam, aby otworzyć udostępnienie drużyny.",
    cloudOff: "Udostępnianie w chmurze nie jest skonfigurowane w tym analizatorze.",
    guestHint: "Tylko do odczytu. Plik demo zostaje na komputerze właściciela.",
    copied: "Skopiowano",
    sharedIntro:
      "Otwórz udostępniony playbook albo notatki. Plik demo zostaje na komputerze właściciela.",
    sharedTitle: "Udostępnione",
    createTeamFirst: "Najpierw utwórz drużynę albo do niej dołącz.",
    loading: "Ładowanie…",
    strats: "Straty",
    rounds: "Rundy",
    liveStart: "Rozpocznij sesję na żywo",
    liveStarting: "Uruchamianie…",
    liveEnd: "Zakończ sesję",
    liveJoinLink: "Link dołączenia",
    liveCopyLink: "Kopiuj link dołączenia",
    liveFollow: "Śledź hosta",
    liveEnded: "Host zakończył tę sesję na żywo.",
    liveParticipants: "Uczestnicy",
    liveVisibility: "Kto może dołączyć",
    liveAnyone: "Każdy z linkiem",
    livePing: "Ping na mapie",
    liveTitle: "Sesja na żywo",
    liveIntro: "Otwórz link sesji na żywo, aby oglądać sparsowaną demkę hosta.",
    liveMissing: "Ta sesja na żywo jest niedostępna.",
    liveDenied: "Nie masz dostępu do tej sesji na żywo.",
    liveSignIn: "Zaloguj się przez Steam, aby otworzyć sesję drużyny.",
    liveChat: "Czat",
    liveChatClose: "Zamknij czat",
    liveChatSend: "Wyślij",
    liveChatPlaceholder: "Wiadomość do pokoju",
    liveHostBadge: "Host",
    saveRounds: "Zapisz rundy",
    saveRoundsConfirm: "Zapisz wybrane rundy",
    savedRoundTitle: "Tytuł",
    savedRoundPick: "Rundy do zapisu",
    savedRoundDelete: "Usuń",
  },
  header: {
    export: "Eksport",
    exportCsv: "Eksport CSV",
    exportPdf: "Eksport PDF",
    exporting: "Eksportowanie…",
    exportCsvAggregated: "Eksport CSV dotyczy jednej demki; wyłącz Widok zbiorczy",
    exportPdfAggregated: "Eksport PDF dotyczy jednej demki; wyłącz Widok zbiorczy",
  },
} satisfies ChromeMessages;

/** Live UI copy. Locale selection is still English until the settings switch lands. */
export function useMessages(): ChromeMessages {
  return en;
}
