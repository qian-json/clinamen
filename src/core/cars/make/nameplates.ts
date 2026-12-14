/**
 * The names cars are sold under, and how the data spells them. The most common ones come first, because
 * that is also the order in which they are suggested. A name is found at the start of the data's own
 * model name, ignoring spaces and dashes. Other spellings follow after "=". Cars sold under another name in
 * the US have both. Anything not listed is left out.
 */
export interface Make {
  /** As the data writes it. */
  from: string[];
  names: string;
}

export const MAKES: Record<string, Make> = {
  Toyota: { from: ['TOYOTA', 'SCION'], names: 'RAV4, Camry, Corolla, Tacoma, Highlander, Sienna, 4Runner, Prius, Tundra, Corolla Cross, Grand Highlander, Yaris, Prius V, Prius C, C-HR, Matrix, Venza, Avalon, Sequoia, Land Cruiser, Camry Solara=SOLARA, Echo, Celica, FJ Cruiser, GR86, GR Supra, GR Corolla, 86, Crown, Crown Signia, bZ4X, bZ, Mirai, Tercel, MR2, Scion tC=TC, Scion xB=XB, Scion xD=XD, Scion FR-S=FRS, Scion iQ=IQ, Scion iM=IM' },
  Honda: { from: ['HONDA'], names: 'Civic, CR-V, Accord, Pilot, Odyssey, HR-V, Fit, Ridgeline, Passport, Element, Insight, Accord Crosstour=CROSSTOUR, CR-Z, Prologue, Clarity, Prelude, S2000' },
  Ford: { from: ['FORD'], names: 'F-150, Escape, Explorer, Fusion, Focus, Edge, Mustang=MUSTANG/SHELBYGT500, Ranger, Bronco, Bronco Sport, Expedition, Maverick, Fiesta, F-250, F-350, F-450, Taurus, Flex, EcoSport, Mustang Mach-E, F-150 Lightning, Transit, Transit Connect, E-Transit, Explorer Sport Trac=EXPLORERSPORTTRAC/EXPLORER4DRSPORTTRAC/SPORTTRAC, Escort, Freestyle, Freestar, Five Hundred, Crown Victoria, Windstar, Excursion, C-Max, Contour, Thunderbird, Taurus X, E-150=E150/ECONOLINE150, E-250=E250, E-350=E350' },
  Chevrolet: { from: ['CHEVROLET'], names: 'Silverado 1500=SILVERADO1500/NEXTGENSILVERADO1500/SILVERADOCLASSIC1500/SILVERADOLIMITED1500/SILVERADOLTD1500/SILVERADO, Equinox, Malibu, Tahoe, Traverse, Colorado, Cruze, Trax, Impala, Suburban, Blazer, Camaro, Corvette, Silverado 2500=SILVERADO2500/NEXTGENSILVERADO2500/SILVERADOCLASSIC2500, Silverado 3500=SILVERADO3500/NEXTGENSILVERADO3500/SILVERADOCLASSIC3500, Sonic, Spark, TrailBlazer, Bolt, Bolt EUV, Cobalt, Aveo, HHR, Volt, Avalanche, Cavalier, Uplander, Venture, S-10=S10, Astro, Equinox EV, Blazer EV, Silverado EV, Monte Carlo, Malibu Maxx, Orlando, Optra, Epica, Metro, Prizm, Tracker, SSR, Express 1500=1500EXPRESS/G1500/H1500/EXPRESS1500, Express 2500=2500EXPRESS/G2500/H2500/EXPRESS2500, Express 3500=3500EXPRESS/G3500/EXPRESS3500' },
  GMC: { from: ['GMC'], names: 'Sierra 1500=SIERRA1500/ALLNEWSIERRA1500/SIERRACLASSIC1500/SIERRALIMITED1500/SERRA1500/SIERRADENALI/SIERRA, Terrain, Acadia, Yukon, Yukon XL, Canyon, Sierra 2500=SIERRA2500/ALLNEWSIERRA2500/SIERRACLASSIC2500, Sierra 3500=SIERRA3500/ALLNEWSIERRA3500/SIERRACLASSIC3500, Envoy, Envoy XL, Jimmy, Sonoma, Safari, Hummer EV, Savana 1500=1500SAVANA/G1500/SAVANA1500, Savana 2500=2500SAVANA/G2500/SAVANA2500, Savana 3500=3500SAVANA/G3500/SAVANA3500' },
  Ram: { from: ['RAM TRUCKS'], names: 'Ram 1500=RAM1500/1500, Ram 1500 Classic, Ram 2500=RAM2500/2500, Ram 3500=RAM3500/3500, Dakota, ProMaster 1500, ProMaster 2500, ProMaster 3500, ProMaster City, Cargo Van=RAMCARGO' },
  Dodge: { from: ['DODGE', 'SRT'], names: 'Grand Caravan, Charger, Challenger, Durango, Journey, Ram 1500, Caravan, Ram 2500, Ram 3500, Dakota, Dart, Avenger, Caliber, Nitro, Magnum, Neon, SX 2.0, Stratus, Intrepid, Hornet, Viper, Sprinter 2500, Sprinter 3500' },
  Jeep: { from: ['JEEP'], names: 'Wrangler, Wrangler Unlimited=WRANGLERUNLIMITED/WRANGLERJKUNLIMITED, Grand Cherokee, Cherokee, Compass, Renegade, Gladiator, Patriot, Liberty, Grand Cherokee L, Commander, Wrangler TJ=TJ, Wagoneer, Grand Wagoneer, Wagoneer L, Grand Wagoneer L, Wagoneer S, Recon' },
  Chrysler: { from: ['CHRYSLER'], names: 'Pacifica, 300, Town & Country, 200, Sebring, PT Cruiser, Grand Caravan (Voyager)=GRANDCARAVAN, Neon, Concorde, Intrepid, 300M, Aspen, Cirrus, Crossfire, LHS' },
  Nissan: { from: ['NISSAN'], names: 'Rogue, Altima, Sentra, Frontier, Pathfinder, Murano, Versa, Maxima, Kicks, Titan, Leaf, Armada=ARMADA/ARMANDA/PATHFINDERARMA, Xterra, Juke, Versa Note, Rogue Sport (Qashqai)=QASHQAI, Micra, Quest, Cube, Ariya, 370Z, 350Z, Z, GT-R, X-Trail, Titan XD, NV200, NV1500, NV2500, NV3500' },
  Hyundai: { from: ['HYUNDAI'], names: 'Elantra, Tucson, Santa Fe, Sonata, Accent, Kona, Palisade=PALISADE/PALASADE, Venue, Ioniq 5, Santa Fe Sport, Santa Fe XL, Ioniq, Ioniq 6, Ioniq 9, Veloster, Santa Cruz, Elantra GT, Elantra Touring, Genesis, Tiburon, Azera, Entourage, Veracruz, Equus, Nexo, XG350, XG300' },
  Kia: { from: ['KIA'], names: 'Sportage, Sorento, Forte, Soul, Telluride, Optima, Rio, Seltos, Sedona, Carnival, K5, Niro, Forte5, Rio5, K4, EV6, EV9, Stinger, Rondo, Spectra, Spectra5, Forte Koup=FORTEKOUP, Magentis, Cadenza, Borrego, Amanti, Sephia, EV4, EV5, K900' },
  Mazda: { from: ['MAZDA'], names: 'Mazda3=MAZDA3/MAZDASPEED3, CX-5, CX-30, CX-9, Mazda6=MAZDA6/MAZDASPEED6, CX-3, CX-50, CX-90, CX-70, CX-7, Mazda5=MAZDA5/5, Mazda2, MX-5 Miata=MX5, Tribute, Protege=PROTEGE/MAZDASPEEDPROTEGE, Protege5, B-Series=B2/B3/B4, MPV, RX-8, 626, MX-30, Millenia' },
  Subaru: { from: ['SUBARU'], names: 'Outback, Forester, Crosstrek=CROSSTREK/XVCROSSTREK, Impreza, Legacy, Ascent, WRX=WRX/IMPREZAWRX, BRZ, Tribeca=TRIBECA/B9TRIBECA, Solterra, Baja, Trailseeker, Uncharted' },
  Volkswagen: { from: ['VOLKSWAGEN'], names: 'Jetta, Tiguan, Golf=GOLF/CITYGOLF, Passat, Atlas, Atlas Cross Sport=ATLASSPORTCROSS/ATLASCROSS, Taos, Beetle=BEETLE/NEWBEETLE, GTI=GTI/GOLFGTI, ID.4, Touareg, Golf R, Rabbit, CC=CC/PASSATCC, Arteon, Eos, Routan, e-Golf, ID. Buzz, EuroVan, Cabrio, Phaeton' },
  Tesla: { from: ['TESLA'], names: 'Model 3, Model Y, Model S, Model X, Cybertruck' },
  BMW: { from: ['BMW'], names: '3 Series, X3, X5, 5 Series, X1, 4 Series, 2 Series, 7 Series, X7, X6, X4, X2, 1 Series, 6 Series, 8 Series, i4, iX, i5, i7, i3, M3, M4, M5, M2, M6, M8, Z4, Z3, Z8, i8, iX3' },
  'Mercedes-Benz': { from: ['MERCEDES-BENZ', 'MERCEDES-AMG', 'MERCEDES'], names: 'C-Class, GLC, E-Class, GLE, GLB, GLA, CLA, A-Class, S-Class, GLS, GLK, M-Class, GL, B-Class, G-Class, CLS, CLK, SLK, SL, CL, SLC, R-Class, CLE, AMG GT, EQB, EQE, EQS, SLS, Sprinter 2500, Sprinter 3500, Sprinter 1500, Sprinter 4500, Metris' },
  Audi: { from: ['AUDI'], names: 'Q5, A4, Q3, A3, Q7, A6, A5, Q8, A7, A8, e-tron, Q4 e-tron, Q6 e-tron, Q8 e-tron, e-tron GT, TT, S4, S5, S3, SQ5, A4 Allroad, A6 Allroad, Allroad, S6, S7, S8, SQ7, SQ8, SQ6 e-tron, SQ8 e-tron, RS 3, RS 4, RS 5, RS 6, RS 7, RS Q8, RS e-tron GT, TTS, TT RS, R8' },
  Lexus: { from: ['LEXUS'], names: 'RX, NX, ES, IS, GX, UX, TX, LX, LS, GS, RC, CT, RZ, HS, LC, SC, LFA' },
  Acura: { from: ['ACURA'], names: 'MDX, RDX, TLX, Integra, TL=TL/3.2TL, ILX, TSX, CSX, EL=EL/1.7EL/1.6EL, RSX, ADX, ZDX, RL=RL/3.5RL, RLX, CL=3.2CL, NSX' },
  Infiniti: { from: ['INFINITI'], names: 'QX60, Q50, QX50, G35, G37, QX80, FX35, QX55, EX35, QX70, Q60, QX30, M35, FX45, JX35, QX56, QX4, G25, EX37, FX37, FX50, M37, M45, M56, Q70, G20, I30, I35, Q45, Q40, G, FX, EX' },
  Cadillac: { from: ['CADILLAC'], names: 'Escalade, XT5, XT4, SRX, CTS, XT6, ATS, CT5, CT4, Lyriq, Escalade ESV, Escalade EXT, Escalade IQ, DTS, STS, DeVille, XTS, CT6, Seville, Eldorado, XLR, Optiq, Vistiq, Catera, ELR' },
  Buick: { from: ['BUICK'], names: 'Enclave, Encore, Encore GX, Envision, LaCrosse, Verano, Regal, Envista, Allure, Lucerne, Century, LeSabre, Rendezvous, Rainier, Park Avenue, Terraza, Cascada' },
  Lincoln: { from: ['LINCOLN'], names: 'Navigator, MKX, MKZ, MKC, Nautilus, Corsair, Aviator, Continental, MKT, MKS, Town Car, LS, Navigator L, Zephyr, Mark LT=MARKLT/LINCOLNMARKLT, Blackwood' },
  Mitsubishi: { from: ['MITSUBISHI'], names: 'Outlander, Outlander Sport (RVR)=RVR, Lancer, Mirage, Eclipse Cross, Galant=GALANT/GALLANT, Eclipse, Lancer Sportback, Mirage G4, Endeavor, Montero, Montero Sport, Diamante, i-MiEV' },
  Volvo: { from: ['VOLVO'], names: 'XC90, XC60, XC40, S60, V60, S90, V90, XC70, S40, V50, V70, S80, C30, C70, EX30, EX90, EX40, EC40=EC40/C40, EX60, V40, S70' },
  Mini: { from: ['MINI'], names: 'Cooper=COOPER/3DOOR/JOHNCOOPERWORKS/CONVERTIBLE/ROADSTER, Countryman=COUNTRYMAN/COOPERCOUNTRYMAN/COOPERSCOUNTRYMAN/COOPERSALL4COUNTRYMAN/JOHNCOOPERWORKSALL4COUNTRYMAN, Clubman=CLUBMAN/COOPERCLUBMAN/COOPERSCLUBMAN/JOHNCOOPERWORKSCLUBMAN, Paceman, Cooper 5-door=5DOOR' },
  Porsche: { from: ['PORSCHE'], names: 'Macan, Cayenne, 911, Panamera, Taycan, Boxster=BOXSTER/718BOXSTER, Cayman=CAYMAN/718CAYMAN, Carrera GT' },
  'Land Rover': { from: ['LAND ROVER'], names: 'Range Rover Sport, Range Rover Evoque=RANGEROVEREVOQUE/EVOQUE, Range Rover, Discovery, Discovery Sport, Defender, Range Rover Velar, LR4, LR2, LR3, Freelander' },
  Jaguar: { from: ['JAGUAR'], names: 'F-Pace, XF, XE, E-Pace, I-Pace, XJ, F-Type, X-Type, S-Type, XK' },
  Genesis: { from: ['GENESIS'], names: 'GV70, GV80, G70, G80, G90, GV60' },
  Pontiac: { from: ['PONTIAC'], names: 'Vibe, G6, Grand Prix, Grand Am, Sunfire, Montana, G5, Wave, Torrent, Aztek, Bonneville, Solstice, Pursuit, G8, G3, Firebird, GTO' },
  Saturn: { from: ['SATURN'], names: 'Vue, Ion, Aura, Astra, Outlook, Relay, Sky, L-Series=L1/L2/L3/LS/LW, S-Series=S' },
  Suzuki: { from: ['SUZUKI'], names: 'SX4, Grand Vitara, Vitara, XL-7=XL7/GRANDVITARAXL7, Swift, Aerio, Kizashi, Esteem, Verona, Equator, Forenza, Reno' },
  Fiat: { from: ['FIAT'], names: '500, 500X, 500L, 124 Spider, 500e' },
  Smart: { from: ['SMART'], names: 'Fortwo' },
  'Alfa Romeo': { from: ['ALFA ROMEO'], names: 'Giulia=GIULIA/GUILIA, Stelvio, Tonale, 4C' },
  Polestar: { from: ['POLESTAR'], names: 'Polestar 2=2/POLESTAR2, Polestar 3=3/POLESTAR3, Polestar 4=4/POLESTAR4, Polestar 1=1/POLESTAR1' },
  Rivian: { from: ['RIVIAN'], names: 'R1T, R1S, R2' },
  Lucid: { from: ['LUCID'], names: 'Air, Gravity' },
  VinFast: { from: ['VINFAST'], names: 'VF 8, VF 9, VF 6, VF 7' },
  Saab: { from: ['SAAB'], names: '9-3, 9-5, 9-2X, 9-7X, 9-4X' },
  Hummer: { from: ['HUMMER'], names: 'H3, H2=H2/HUMMERH2, H3T, H2 SUT' },
  Maserati: { from: ['MASERATI'], names: 'Levante, Ghibli, Quattroporte, Grecale, GranTurismo, GranCabrio, Spyder, Coupe, MC20' },
  Oldsmobile: { from: ['OLDSMOBILE'], names: 'Alero, Intrigue, Silhouette, Bravada, Aurora' },
  Mercury: { from: ['FORD', 'MERCURY'], names: 'Grand Marquis=GRANDMARQUIS/MERCURYGRANDMARQUIS, Cougar, Marauder=MERCURYMARAUDER' },
  Isuzu: { from: ['ISUZU'], names: 'Rodeo, Trooper, Ascender, Axiom, Hombre' },
  Daewoo: { from: ['DAEWOO'], names: 'Lanos, Nubira, Leganza' },
  Fisker: { from: ['FISKER'], names: 'Ocean, Karma' },
};
