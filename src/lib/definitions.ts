/**
 * Mode de calcul de chaque chiffre des tableaux de bord, affiché au survol (InfoTip).
 * Source unique : à mettre à jour en même temps que la requête ou le mart correspondant.
 */
export const DEF = {
  collecte:
    "Somme des montants souscrits (intent amount) des souscriptions payées : date de paiement renseignée, sans attendre la validation. Souscriptions supprimées de Hub exclues.",
  kyc: "Leads investisseurs ayant au moins un compte Hub au KYC complété et non refusé (statut KYC du compte ≠ REFUSED). Daté par la première complétion KYC.",
  operations:
    "Opérations Hub au statut SUBSCRIPTION_ENDED (souscriptions fermées), datées par leur dernière validation (à défaut, leur dernier paiement). « En cours » : PRE_SUBSCRIPTION_OPENED ou SUBSCRIPTION_OPEN aujourd'hui. Non filtré par conseiller.",
  leads: "Fiches People de type Investor. Datées par la création de la fiche.",
  r1: "Leads ayant une date de R1 renseignée. Daté par la date de R1.",
  r0: "Leads ayant une date de R0 ou de R1 renseignée (un R1 implique un R0). Daté par la date de R0, ou de R1 si le R0 est vide.",
  hub:
    "Leads marqués « is in Hub » sur People (posé par la synchro Hub → Attio), ou ayant un KYC complété. Une personne compte une fois, même avec plusieurs comptes. Daté par son inscription Hub (Hub Sign Up Date ; à défaut, création de son plus ancien compte, puis première complétion KYC) ; sans aucune de ces dates, compté seulement « depuis le début ».",
  clients:
    "Cycle de vie Attio au moins « Client ». Daté par le premier paiement d'une souscription (à défaut, le premier investissement Hub).",
  repeaters: "Cycle de vie Attio « Repeater ». Daté par le premier paiement sur une deuxième opération.",
  cost: "Dépenses publicitaires de la période (Meta, Google Ads, LinkedIn) divisées par le nombre atteint à l'étape sur la même période, tous canaux confondus (organique compris).",
  costPaid:
    "Mêmes dépenses divisées par ce qu'ont atteint, sur la période, les seuls leads Meta / Google Ads / LinkedIn payants (arrivés après le premier jour de dépense de leur plateforme). Détail par plateforme : onglet Acquisition payante.",
  investi:
    "Somme des souscriptions payées à ce jour (date de paiement renseignée, souscriptions supprimées exclues) par ces leads, tous comptes Hub de la personne confondus. Même règle que « Collecté ».",
  cohortHub:
    "Personnes inscrites sur Hub, regroupées par date d'inscription (Hub Sign Up Date du profil ; à défaut, création de leur plus ancien compte, puis première complétion KYC). Une personne compte une fois, même si elle a plusieurs comptes (nom propre, société…).",
  collecteMensuelle: "Montant des souscriptions payées, rangé par mois de date de paiement. Souscriptions supprimées exclues.",
  kycMensuel:
    "Mêmes membres que « KYC complétés », datés par la première complétion KYC parmi leurs comptes non refusés (heure de Paris).",
  // Tableau de bord Levées (une opération ; montant = intent amount ; souscriptions supprimées exclues)
  leveeEngage: "Toutes les souscriptions de l'opération : pré-souscrites (pas encore signées) et signées.",
  leveeSigne: "Souscriptions ayant une date de signature.",
  leveeEmis: "Souscriptions payées, ou dont le paiement est déclaré émis (paiement émis renseigné, pas encore reçu).",
  leveePaye: "Souscriptions ayant une date de paiement : l'argent est reçu, validation Hub ou non.",
  leveeValide: "Souscriptions ayant une date de validation dans Hub.",
  leveeInvestisseurs:
    "Comptes Hub distincts ayant signé au moins une souscription, face à la limite d'investisseurs d'une opération privée (149 par défaut, réglable dans le planning de l'opération).",
  leveeTicket: "Montant signé divisé par le nombre de souscriptions signées ; médiane des montants signés.",
  leveePre: "Souscriptions sans date de signature : montant total et nombre de comptes distincts.",
  leveeNonEmis:
    "Souscriptions signées dont le paiement n'est pas encore émis (statut PendingPayment, paiement émis vide). Retardataire = signée il y a plus de 3 jours (72 h), à relancer en priorité. En dessous : paiement déclaré émis, pas encore reçu (date de paiement vide), en général sans action.",
  leveeKyc: "Statut KYC (type) des comptes ayant signé. Tout statut autre que VALIDATED est à débloquer.",
  leveeHorsAgrement:
    "Souscriptions de l'opération (toutes étapes) dont le compte Hub est coché « Hors agrément » (domiciliation hors des pays agréés). Opération publique : un compte hors agrément n'a droit qu'à sa première opération ; le chiffre compte ceux qui avaient déjà signé une autre opération avant (hors règle). Opération privée : pas de restriction, le chiffre reste à 0. La liste montre toutes les souscriptions hors agrément.",
  // Tableau de bord KYC (comptes Hub obj_accounts, un compte = un KYC, statut actuel type_7)
  kycPending:
    "Comptes au statut COMPLETED, maintenant : KYC complété par l'investisseur, ni validé ni refusé. Objectif : 10 au plus. « Depuis plus de 3 jours » = complété (ou recomplété) il y a plus de 72 h.",
  kycSpeed:
    "KYC complétés dans le mois (première complétion) décidés en 3 jours au plus : validés, et refusés quand la date de refus existe. Un KYC toujours en attente compte comme hors délai dès qu'il a plus de 3 jours ; un refus sans date est hors calcul. Délai médian : jusqu'à la décision, les KYC encore en attente comptant pour leur attente actuelle. Comparé au mois précédent.",
  kycCompleted:
    "Comptes dont le KYC a été complété au moins une fois dans la période (date de première complétion, heure de Paris), répartis selon leur statut actuel. Traités = validés ou refusés.",
  // Tableau de bord Calls (appels sortants rattachés à une séquence ; contact = numéro appelé)
  callsContacts: "Numéros distincts appelés au moins une fois sur la liste. Ne comptent pas comme appels : les appels annulés (numérotation parallèle coupée), en file ou seulement initiés.",
  callsConnexion: "Contacts joints au moins une fois (issue « connected » ou « meeting booked ») divisés par les contacts appelés.",
  callsEchange:
    "Contacts ayant eu au moins un appel connecté d'au moins la durée choisie (2 ou 5 minutes), divisés par les contacts appelés. En dessous : la même chose rapportée aux contacts joints.",
  callsAvant:
    "Pour les contacts joints : rang moyen du premier appel connecté (1 = joint dès le premier appel). Élevé = la liste répond mal.",
  callsSans:
    "Pour les contacts jamais joints : nombre moyen d'appels reçus. Faible = la liste n'a pas été assez travaillée, il reste du potentiel.",
  leveeRythme:
    "Cumul des montants par jour : pré-souscrits à la date d'intention, signés à la date de signature, payés à la date de paiement.",
} as const;
