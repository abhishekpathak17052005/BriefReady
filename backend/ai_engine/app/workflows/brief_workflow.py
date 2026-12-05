from functools import lru_cache

from langgraph.graph import END, START, StateGraph

from ai_engine.app.nodes.analysis import (
    classify_requirements,
    extract_requirements,
    generate_clarifications_and_deliverables,
    validate_input,
    validate_output,
)
from ai_engine.app.workflows.state import BriefState


@lru_cache
def build_brief_workflow():
    graph = StateGraph(BriefState)
    graph.add_node("input_validation", validate_input)
    graph.add_node("requirement_extraction", extract_requirements)
    graph.add_node("requirement_classification", classify_requirements)
    graph.add_node("clarification_and_deliverables", generate_clarifications_and_deliverables)
    graph.add_node("output_validation", validate_output)
    graph.add_edge(START, "input_validation")
    graph.add_edge("input_validation", "requirement_extraction")
    graph.add_edge("requirement_extraction", "requirement_classification")
    graph.add_edge("requirement_classification", "clarification_and_deliverables")
    graph.add_edge("clarification_and_deliverables", "output_validation")
    graph.add_edge("output_validation", END)
    return graph.compile()
