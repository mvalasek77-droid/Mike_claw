"""Run the real CodeGenie server with the stand-in AI, for the e2e run."""
import dataclasses
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(1, sys.argv[1])  # backend dir

os.environ["CODEGENIE_ALLOW_SERVER_KEY"] = "1"  # stand-in AI acts as the server's key

import uvicorn  # noqa: E402

from genie_swarm import api  # noqa: E402
from tip_llm import TipAppLLM  # noqa: E402

llm = TipAppLLM()
api.state.llm = llm
api.state.config = dataclasses.replace(api.state.config, workspace_root=HERE / "workspaces")
api.STREAM_HEARTBEAT_S = 2.0  # so keepalives show up within a short run

# Control hooks for the driver (not part of the product).
from fastapi import APIRouter  # noqa: E402

ctl = APIRouter()


@ctl.post("/_e2e/credit/{state}")
async def set_credit(state: str):
    llm.out_of_credit = state == "empty"
    return {"out_of_credit": llm.out_of_credit}


@ctl.get("/_e2e/calls")
async def calls():
    return llm.calls


api.app.include_router(ctl)
uvicorn.run(api.app, host="127.0.0.1", port=int(sys.argv[2]), log_level="warning")
