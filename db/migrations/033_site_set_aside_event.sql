-- Contrat site_events.publication.v1 (§6) : la boîte d'envoi porte aussi « ce que le site a mis de côté à la lecture ».
-- Ajoute le type `catalogue.set_aside` et la version `site_events.publication.v1` aux listes fermées ; les anciens restent permis.
-- Sans effet tant que l'émission est éteinte (SITE_SET_ASIDE_EVENTS_ENABLED vide, défaut). Aucune donnée existante modifiée.
ALTER TABLE site_outbox_event DROP CONSTRAINT site_outbox_event_event_type_check;
ALTER TABLE site_outbox_event ADD CONSTRAINT site_outbox_event_event_type_check
  CHECK (event_type IN ('quote.requested', 'order.received', 'message.received', 'catalogue.set_aside'));
ALTER TABLE site_outbox_event DROP CONSTRAINT site_outbox_event_contract_version_check;
ALTER TABLE site_outbox_event ADD CONSTRAINT site_outbox_event_contract_version_check
  CHECK (contract_version IN ('site_events.v1', 'site_events.v2', 'site_events.publication.v1'));
-- Un événement de mise de côté porte exactement son type et sa version, et rien d'autre ne les porte.
ALTER TABLE site_outbox_event ADD CONSTRAINT site_outbox_event_set_aside_contract
  CHECK ((event_type = 'catalogue.set_aside') = (contract_version = 'site_events.publication.v1'));
