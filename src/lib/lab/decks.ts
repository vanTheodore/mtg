/**
 * Laboratorio · mazos de demostración.
 *
 * Son listas de nombres que el catálogo ya contiene: Phase resuelve, baraja y
 * valida. No hay reglas aquí, sólo qué cartas se ponen sobre la mesa para que
 * la composición se pueda juzgar con tableros reales y densos.
 */
export const LAB_DECKS = {
  player: {
    main_deck: [
      ...Array(9).fill('Plains'), ...Array(9).fill('Forest'),
      'Savannah Lions', 'Savannah Lions', 'Savannah Lions',
      'Grizzly Bears', 'Grizzly Bears', 'Grizzly Bears',
      'Charging Paladin', 'Charging Paladin',
      'Blade Splicer', 'Blade Splicer',
      'Serra Angel', 'Serra Angel',
      'Baneslayer Angel',
      'Kalonian Tusker', 'Kalonian Tusker',
      'Rancor', 'Rancor', 'Giant Growth', 'Giant Growth',
      'Swords to Plowshares', 'Path to Exile', 'Pacifism', 'Holy Day',
      // una búsqueda real: la mesa tiene que enseñar la biblioteca, no una lista
      'Sylvan Scrying', 'Sylvan Scrying'
    ]
  },
  opponent: {
    main_deck: [
      ...Array(10).fill('Mountain'), ...Array(8).fill('Forest'),
      'Goblin Guide', 'Goblin Guide', 'Goblin Guide',
      'Monastery Swiftspear', 'Monastery Swiftspear',
      'Fervent Champion', 'Fervent Champion',
      'Viashino Pyromancer', 'Viashino Pyromancer',
      'Goblin Chainwhirler',
      'Kalonian Tusker', 'Kalonian Tusker',
      'Leatherback Baloth',
      'Lightning Bolt', 'Lightning Bolt', 'Shock', 'Shock',
      'Colossal Might', 'Rancor'
    ]
  }
} as const;
