"""Pytest suite proving tenant isolation, controlled approval lifecycle, and onboarding security."""
from datetime import date
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.api.v1.banks import Principal, assert_tenant_access, validate_transition
from app.schemas.multi_bank import BankApplicationCreate


def test_cross_tenant_read_denied():
    bank_a_user = Principal(actor_id="uid-bank-a", email="a@bank-a.example", active_tenants={"app-bank-a"})
    with pytest.raises(HTTPException) as exc:
        assert_tenant_access(bank_a_user, tenant_id="app-bank-b", owner_actor_id="uid-bank-b")
    assert exc.value.status_code == 403


def test_revoked_member_denied():
    revoked_user = Principal(actor_id="uid-revoked", email="ex@bank-b.example", active_tenants=set())
    with pytest.raises(HTTPException) as exc:
        assert_tenant_access(revoked_user, tenant_id="app-bank-b", owner_actor_id="uid-bank-b")
    assert exc.value.status_code == 403


def test_platform_admin_can_review():
    admin = Principal(actor_id="uid-admin", email="akhilteljeeru@gmail.com", is_platform_admin=True)
    assert_tenant_access(admin, tenant_id="app-bank-b", owner_actor_id="uid-bank-b")


def test_applicant_cannot_self_approve():
    with pytest.raises(HTTPException) as exc:
        validate_transition("Submitted", "Approved", is_platform_admin=False)
    assert exc.value.status_code == 403


def test_admin_requires_notes_for_rejection():
    with pytest.raises(HTTPException) as exc:
        validate_transition("Under Review", "Rejected", is_platform_admin=True, review_notes="no")
    assert exc.value.status_code == 422


def test_admin_valid_approval_transition():
    validate_transition("Under Review", "Approved", is_platform_admin=True, review_notes="Verified documents and license.")


def test_forbidden_extra_fields_rejected():
    with pytest.raises(ValidationError):
        BankApplicationCreate(
            legal_name="Alpha Bank Ltd",
            trade_name="Alpha Bank",
            entity_type="Commercial Bank",
            country="India",
            incorporation_date=date(2015, 5, 1),
            headquarters_address="10 MG Road, Bengaluru",
            headquarters_city="Bengaluru",
            regulator_name="RBI",
            registration_number="RBI-12345",
            regulatory_jurisdiction="India",
            swift_bic="ALPHINBBXXX",
            official_email="ops@alphabank.example",
            official_phone="+91-80-55551234",
            official_website="https://alphabank.example",
            authorized_rep_name="Riya Sen",
            authorized_rep_title="Chief Compliance Officer",
            authorized_rep_email="riya@alphabank.example",
            authorized_rep_id_ref="MANDATE-01",
            initial_branch_code="BLR-01",
            initial_branch_name="Main Branch",
            initial_branch_city="Bengaluru",
            initial_branch_address="10 MG Road, Bengaluru",
            initial_branch_routing_code="ALPH0000101",
            initial_branch_type="Headquarters",
            tech_contact_name="Arjun Mehta",
            tech_contact_email="tech@alphabank.example",
            tech_contact_phone="+91-80-55559876",
            production_api_secret="SHOULD_FAIL",  # type: ignore[call-arg]
        )
