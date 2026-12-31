/**
 * Chrome strings for the shared dialog and the radar overlays.
 * English is the live catalog. Polish keeps the same keys so a locale switch
 * can read `pl` without a missing label.
 */
export interface ChromeMessages {
  dialog: { close: string };
  timeline: { open: string };
  toolbar: { overallForks: string };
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
  groupHits: {
    hintSide: string;
    hintPlayer: string;
    list: string;
    side: string;
    all: string;
    pistol: string;
    eco: string;
    force: string;
    full: string;
    empty: string;
    pathHintSide: string;
    pathHintPlayer: string;
    pathMeta: string;
    hiddenRuns: string;
  };
}

export const en = {
  dialog: { close: "Close" },
  timeline: { open: "Stats timeline" },
  toolbar: { overallForks: "Overall path forks" },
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
  groupHits: {
    hintSide: "Share of time this side spent in each layout group",
    hintPlayer: "Share of time this player spent in each layout group",
    list: "Layout group hits",
    side: "Layout group side",
    all: "All",
    pistol: "Pistol",
    eco: "Eco",
    force: "Force",
    full: "Full",
    empty: "No layout-group samples for this filter.",
    pathHintSide:
      "Overall forks for this side. Rare runs below the min-share cutoff stay off the tree.",
    pathHintPlayer:
      "Overall forks for this player. Rare runs below the min-share cutoff stay off the tree.",
    pathMeta: "{runs} runs · {branches} branches",
    hiddenRuns: "{count} runs sit off the drawn forks",
  },
} satisfies ChromeMessages;

export const pl = {
  dialog: { close: "Zamknij" },
  timeline: { open: "Oś statystyk" },
  toolbar: { overallForks: "Rozgałęzienia ścieżek Overall" },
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
  groupHits: {
    hintSide: "Udział czasu, jaki ta strona spędziła w każdej grupie układu",
    hintPlayer: "Udział czasu, jaki ten gracz spędził w każdej grupie układu",
    list: "Trafienia grup układu",
    side: "Strona grup układu",
    all: "Wszystkie",
    pistol: "Pistol",
    eco: "Eco",
    force: "Force",
    full: "Full",
    empty: "Brak próbek grup układu dla tego filtra.",
    pathHintSide:
      "Rozgałęzienia Overall dla tej strony. Rzadkie biegi poniżej progu min share zostają poza drzewem.",
    pathHintPlayer:
      "Rozgałęzienia Overall dla tego gracza. Rzadkie biegi poniżej progu min share zostają poza drzewem.",
    pathMeta: "{runs} biegów · {branches} rozgałęzień",
    hiddenRuns: "{count} biegów leży poza narysowanymi rozgałęzieniami",
  },
} satisfies ChromeMessages;

/** Live UI copy. Locale selection is still English until the settings switch lands. */
export function useMessages(): ChromeMessages {
  return en;
}
