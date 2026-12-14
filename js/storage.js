const STORAGE_KEY = "cineshelf_tmdb_v1";

function getShelf() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    return [];
  }
}

function saveShelf(items) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function addToShelf(newItem) {
  const items = getShelf();
  const existingIndex = items.findIndex(
    (item) => item.id === newItem.id && item.type === newItem.type
  );

  if (existingIndex !== -1) {
    items[existingIndex].status = newItem.status;
  } else {
    items.push(newItem);
  }
  saveShelf(items);
}