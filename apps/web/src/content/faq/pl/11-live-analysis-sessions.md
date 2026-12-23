# Czy serwer przechowuje demo podczas analizy?

Nie. Surowy plik `.dem` nigdy nie jest wysyłany ani przechowywany na serwerze.

Przy lokalnej analizie sparsowane demo zostaje w tej przeglądarce. Zamknięcie karty kończy lokalną sesję.

Sesja analizy na żywo, gdy backend jest skonfigurowany, wysyła tylko już sparsowane demo. Serwer trzyma ten sparsowany ładunek w pamięci RAM, dopóki pokój jest aktywny, i usuwa go, gdy host kończy sesję albo mija limit bezczynności. Uczestnicy dostają odtwarzanie, rysunki, pingi i czat przez połączenie pokoju. Surowy plik `.dem` nadal nie jest wysyłany.

Zapis wybranych rund przechowuje skompresowany gzipem wycinek wskazanych rund: nagłówek i metadane meczu oraz tylko te rundy. Nie zapisuje całego meczu i nie zapisuje surowego pliku `.dem`.
