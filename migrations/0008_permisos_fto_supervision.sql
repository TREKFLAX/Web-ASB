-- Ajuste de permisos: Flight Supervisor (rango 5) puede evaluar FTO según SOP-009.
-- La evaluación sigue limitada en backend a rango 5 o superior y nunca permite autoevaluación.
UPDATE rank_permissions
   SET can_view=1, can_approve=1
 WHERE module='academy' AND rank_id=5;
