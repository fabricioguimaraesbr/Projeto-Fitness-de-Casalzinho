#!/usr/bin/env python3
"""Gera o Atalho "Casalzinho Fit" (arquivo .shortcut, ainda sem assinatura).

O iPhone só importa atalhos assinados. Depois de gerar, assine no Mac:
    shortcuts sign --mode anyone --input atalho/casalzinho-fit-sem-assinatura.shortcut --output "atalho/Casalzinho Fit.shortcut"

Ao importar, o iPhone pergunta o token (Ajustes → Atalho do iPhone, no app).
O atalho lê do app Saúde: passos, minutos de exercício, calorias ativas (de hoje)
e as fases de sono das últimas 24 h, e envia para /api/ingest.
"""
import plistlib
import sys
import uuid
from pathlib import Path

URL = sys.argv[1] if len(sys.argv) > 1 else "https://casal-fitness.fabricioguimaraes.com.br/api/ingest"
OUT = Path(__file__).resolve().parent.parent / "atalho" / "casalzinho-fit-sem-assinatura.shortcut"
OBJ = "￼"  # marcador de variável dentro de um texto


def uid():
    return str(uuid.uuid4()).upper()


def ref(out_uuid, name):
    return {"OutputUUID": out_uuid, "OutputName": name, "Type": "ActionOutput"}


def attachment(out_uuid, name):
    return {"Value": ref(out_uuid, name), "WFSerializationType": "WFTextTokenAttachment"}


def text(s="", tokens=()):
    """Texto com variáveis: tokens = [(posição, uuid, nome)]."""
    return {
        "Value": {"string": s, "attachmentsByRange": {f"{{{pos}, 1}}": ref(u, n) for pos, u, n in tokens}},
        "WFSerializationType": "WFTextTokenString",
    }


def plain(s):
    return {"Value": {"string": s}, "WFSerializationType": "WFTextTokenString"}


def action(identifier, **params):
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{identifier}", "WFWorkflowActionParameters": params}


def find_health(kind, date_row):
    u = uid()
    templates = [
        {"Bounded": True, "Operator": 4, "Property": "Type", "Removable": False,
         "Values": {"Enumeration": {"Value": kind, "WFSerializationType": "WFStringSubstitutableState"}}},
        date_row,
    ]
    return u, action("filter.health.quantity", UUID=u, WFContentItemFilter={
        "Value": {"WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
                  "WFActionParameterFilterTemplates": templates},
        "WFSerializationType": "WFContentPredicateTableTemplate"})


TODAY = {"Bounded": True, "Operator": 1002, "Property": "Start Date", "Removable": False,
         "Values": {"Number": "7", "Unit": 16}}
LAST_DAY = {"Bounded": True, "Operator": 1001, "Property": "Start Date", "Removable": False,
            "Values": {"Number": 1, "Unit": 16384}}  # nas últimas 24 h (sono da noite passada)


def statistics_sum(src_uuid):
    u = uid()
    return u, action("statistics", UUID=u, WFStatisticsOperation="Sum",
                     WFInput=attachment(src_uuid, "Health Samples"))


def details(src_uuid, prop):
    u = uid()
    return u, action("properties.health.quantity", UUID=u, WFContentItemPropertyName=prop,
                     WFInput=attachment(src_uuid, "Health Samples"))


def item(key, out_uuid, name):
    return {"WFItemType": 0, "WFKey": plain(key), "WFValue": text(OBJ, [(0, out_uuid, name)])}


actions = []
# 0 — token (preenchido na importação)
tok = uid()
actions.append(action("gettext", UUID=tok, WFTextActionText="COLE-SEU-TOKEN-AQUI"))

fields = []
for key, kind in [("steps", "Steps"), ("exercise_min", "Exercise Minutes"), ("active_kcal", "Active Calories")]:
    f_u, f_a = find_health(kind, TODAY)
    s_u, s_a = statistics_sum(f_u)
    actions += [f_a, s_a]
    fields.append(item(key, s_u, "Statistics"))

sl_u, sl_a = find_health("Sleep", LAST_DAY)
v_u, v_a = details(sl_u, "Value")
d_u, d_a = details(sl_u, "Duration")
actions += [sl_a, v_a, d_a]
fields.append(item("sleep_values", v_u, "Details of Health Sample"))
fields.append(item("sleep_durations", d_u, "Details of Health Sample"))

post = uid()
actions.append(action(
    "downloadurl", UUID=post, WFURL=URL, WFHTTPMethod="POST", WFHTTPBodyType="JSON",
    ShowHeaders=True,
    WFHTTPHeaders={"Value": {"WFDictionaryFieldValueItems": [
        {"WFItemType": 0, "WFKey": plain("Authorization"), "WFValue": text("Bearer " + OBJ, [(7, tok, "Text")])},
    ]}, "WFSerializationType": "WFDictionaryFieldValue"},
    WFJSONValues={"Value": {"WFDictionaryFieldValueItems": fields}, "WFSerializationType": "WFDictionaryFieldValue"},
))
actions.append(action("notification", WFNotificationActionTitle="Casalzinho Fit",
                      WFNotificationActionBody="Dados do Saúde enviados 💪", WFNotificationActionSound=False))

shortcut = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowHasOutputFallback": False,
    "WFWorkflowHasShortcutInputVariables": False,
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59511, "WFWorkflowIconStartColor": 4282601983},
    "WFWorkflowImportQuestions": [{
        "ActionIndex": 0, "Category": "Parameter", "DefaultValue": "",
        "ParameterKey": "WFTextActionText",
        "Text": "Cole o seu token do Casalzinho Fit (no app: Ajustes → Atalho do iPhone → Gerar token)",
    }],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowName": "Casalzinho Fit",
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowTypes": [],
}

OUT.parent.mkdir(exist_ok=True)
with open(OUT, "wb") as fh:
    plistlib.dump(shortcut, fh, fmt=plistlib.FMT_XML)
print(f"gerado: {OUT}  ({len(actions)} ações)")
